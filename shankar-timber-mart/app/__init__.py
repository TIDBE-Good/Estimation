"""Shankar Timber Mart — Estimation, Sales, Billing & Business Management."""
import gzip
import logging
import mimetypes
import os
import secrets
import sqlite3
from datetime import timedelta

from flask import Flask, jsonify, request
from werkzeug.exceptions import HTTPException

from .db import close_db, connect, database_url, init_schema, is_pg, is_pg_target, table_columns
from .util import ApiError, now, now_str

# the bundled Lexend font: Windows does not know .woff2, so name its type for every host
mimetypes.add_type("font/woff2", ".woff2")

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DEFAULT_ADMIN_PASSWORD = "Admin@123"
log = logging.getLogger("stm")


def _load_dotenv(path):
    """Tiny .env reader (KEY=VALUE lines) so no extra dependency is needed."""
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def _secret_key(instance_dir):
    if os.environ.get("SECRET_KEY"):
        return os.environ["SECRET_KEY"]
    path = os.path.join(instance_dir, "secret_key")
    if os.path.exists(path):
        with open(path) as f:
            return f.read().strip()
    key = secrets.token_hex(32)
    with open(path, "w") as f:
        f.write(key)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return key


def migrate(conn):
    """Bring an existing database up to the current schema (safe to run on every start)."""
    cols = table_columns(conn, "products")
    if "model_no" not in cols:
        conn.execute("ALTER TABLE products ADD COLUMN model_no TEXT")
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS ux_products_model_no ON products(model_no COLLATE NOCASE) "
                 "WHERE model_no IS NOT NULL AND model_no <> ''")
    cols = table_columns(conn, "customers")
    for col in ("req_product_type", "req_product", "req_size", "req_colour", "req_items"):
        if col not in cols:
            conn.execute(f"ALTER TABLE customers ADD COLUMN {col} TEXT")
    # several company profiles: each estimate / invoice / payment remembers the company that issued it
    for table in ("estimates", "invoices", "payments"):
        cols = table_columns(conn, table)
        if cols and "company_id" not in cols:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN company_id INTEGER")
    # WhatsApp follow-ups of estimates not yet billed (the table itself comes from schema.sql)
    cols = table_columns(conn, "estimates")
    for col, kind in (("followup_stopped_at", "TEXT"), ("followup_stopped_by", "INTEGER"), ("followup_auto_at", "TEXT"),
                      ("followup_auto_by", "INTEGER"), ("followup_lang", "TEXT"), ("followup_start", "TEXT")):
        if cols and col not in cols:
            conn.execute(f"ALTER TABLE estimates ADD COLUMN {col} {kind}")
    if cols:
        # follow-ups begun before "Start" existed counted from the estimate date
        conn.execute("UPDATE estimates SET followup_start = estimate_date WHERE followup_start IS NULL AND "
                     "(followup_auto_at IS NOT NULL OR id IN (SELECT estimate_id FROM estimate_followups))")
    # WhatsApp ticks (sent / delivered / read) and read receipts for the customers' messages
    for table, extra in (("whatsapp_outbox", (("wa_id", "TEXT"),)),
                         ("whatsapp_chat", (("remote_jid", "TEXT"), ("receipt_at", "TEXT"), ("file_name", "TEXT"),
                                           ("file_ref", "TEXT"), ("file_data", "TEXT")))):
        tcols = table_columns(conn, table)
        if not tcols:
            continue
        for col, kind in extra + (("ack", "INTEGER NOT NULL DEFAULT 0"), ("delivered_at", "TEXT"), ("seen_at", "TEXT")):
            if col not in tcols:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {kind}")
        if "ack" not in tcols:      # sent before ticks were kept: one tick
            conn.execute(f"UPDATE {table} SET ack = 1 WHERE status = 'sent'")
    if table_columns(conn, "whatsapp_outbox"):
        conn.execute("CREATE INDEX IF NOT EXISTS ix_whatsapp_outbox_wa_id ON whatsapp_outbox(wa_id)")
    if table_columns(conn, "whatsapp_chat"):    # customers' messages from before: no read receipt is owed for them
        conn.execute("UPDATE whatsapp_chat SET receipt_at = COALESCE(read_at, created_at) WHERE direction = 'in' "
                     "AND receipt_at IS NULL AND remote_jid IS NULL")
    # WhatsApp is linked by QR code only: drop what the removed "link with phone number" left behind
    if "followup_texts" in cols:   # messages edited by hand are no longer used: forget them
        conn.execute("UPDATE estimates SET followup_texts = NULL WHERE followup_texts IS NOT NULL")
    if table_columns(conn, "settings"):
        conn.execute("DELETE FROM settings WHERE key = 'wa_sender_pair'")


def bootstrap_database(path, admin_password=None, upload_dir=None, sample_prices=False):
    """Create tables, seed the catalogue and the first admin account if missing.
    sample_prices: give every product a ready-made demo rate once (see sample_prices.py)."""
    from .auth import hash_password
    from .seed import seed_catalogue
    conn = connect(path)
    try:
        if is_pg(conn):
            # several serverless instances may start at once: one at a time creates/updates the tables
            conn.execute("BEGIN IMMEDIATE")
        init_schema(conn)
        migrate(conn)
        if not conn.in_transaction:
            conn.execute("BEGIN IMMEDIATE")
        if conn.execute("SELECT COUNT(*) FROM categories").fetchone()[0] == 0:
            seed_catalogue(conn)
        from .settings_store import migrate_companies
        migrate_companies(conn, upload_dir)
        if sample_prices:
            from .sample_prices import sample_prices_once
            sample_prices_once(conn)
        if conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0:
            pw = admin_password or os.environ.get("ADMIN_PASSWORD") or DEFAULT_ADMIN_PASSWORD
            conn.execute("INSERT INTO users(username, full_name, role, password_hash, created_at) VALUES (?,?,?,?,?)",
                         ("admin", "Administrator", "admin", hash_password(pw), now_str()))
            conn.execute("INSERT INTO audit_log(username, action, entity, summary, created_at) VALUES (?,?,?,?,?)",
                         ("system", "user_create", "user", "Initial admin account created", now_str()))
        conn.execute("COMMIT")
    finally:
        conn.close()


def auto_backup(db_path, backup_dir, keep=14):
    """One automatic backup per day (on first start of the day); keeps the last `keep`.
    SQLite only: a Postgres provider (e.g. Neon) keeps its own backups / point-in-time restore."""
    if is_pg_target(db_path) or not os.path.exists(db_path):
        return None
    os.makedirs(backup_dir, exist_ok=True)
    target = os.path.join(backup_dir, f"auto_{now().strftime('%Y%m%d')}.db")
    if not os.path.exists(target):
        src = sqlite3.connect(db_path)
        dst = sqlite3.connect(target)
        with dst:
            src.backup(dst)
        dst.close()
        src.close()
    files = sorted(f for f in os.listdir(backup_dir) if f.startswith("auto_") and f.endswith(".db"))
    for old in files[:-keep]:
        os.remove(os.path.join(backup_dir, old))
    return target


def create_app(test_config=None):
    _load_dotenv(os.path.join(BASE_DIR, ".env"))
    instance_dir = os.environ.get("INSTANCE_DIR") or os.path.join(BASE_DIR, "instance")
    os.makedirs(instance_dir, exist_ok=True)

    app = Flask(__name__, static_folder="static", static_url_path="/static")
    app.config.update(
        # PostgreSQL when DATABASE_URL / POSTGRES_URL is set (e.g. Neon on Vercel), else a local SQLite file
        DATABASE=database_url() or os.environ.get("DATABASE_PATH") or os.path.join(instance_dir, "shankar_timber.db"),
        UPLOAD_DIR=os.path.join(instance_dir, "uploads"),
        BACKUP_DIR=os.environ.get("BACKUP_DIR") or os.path.join(instance_dir, "backups"),
        SECRET_KEY=_secret_key(instance_dir),
        SESSION_COOKIE_NAME="stm_session",
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=os.environ.get("SESSION_COOKIE_SECURE", "0") == "1",
        PERMANENT_SESSION_LIFETIME=timedelta(days=7),
        SESSION_IDLE_MINUTES=int(os.environ.get("SESSION_IDLE_MINUTES", "480")),
        MAX_CONTENT_LENGTH=4 * 1024 * 1024,
        DEMO_MODE=os.environ.get("DEMO_MODE", "0") == "1",
        TRUST_PROXY=os.environ.get("TRUST_PROXY", "0") == "1",
        JSON_SORT_KEYS=False,
    )
    if test_config:
        app.config.update(test_config)
    app.json.sort_keys = False
    app.json.ensure_ascii = False

    bootstrap_database(app.config["DATABASE"], upload_dir=app.config["UPLOAD_DIR"],
                       sample_prices=app.config.get("SAMPLE_PRICES", not app.config.get("TESTING")))
    if not app.config.get("TESTING"):
        try:
            auto_backup(app.config["DATABASE"], app.config["BACKUP_DIR"])
        except Exception as exc:  # never block start-up on a backup problem
            log.warning("Automatic backup failed: %s", exc)

    from . import admin, agent, api_core, auth, customers, documents, followups, reports, voice
    app.register_blueprint(auth.bp)
    app.register_blueprint(api_core.bp)
    app.register_blueprint(customers.bp)
    app.register_blueprint(documents.bp)
    app.register_blueprint(reports.bp)
    app.register_blueprint(voice.bp)
    app.register_blueprint(agent.bp)
    app.register_blueprint(admin.bp)
    app.register_blueprint(followups.bp)
    app.register_blueprint(followups.sender_bp)
    app.before_request(auth.guard_api)
    app.teardown_appcontext(close_db)

    @app.errorhandler(ApiError)
    def _api_error(err):
        body = {"error": err.message}
        if err.field:
            body["field"] = err.field
        if err.code:
            body["code"] = err.code
        return jsonify(body), err.status

    @app.errorhandler(HTTPException)
    def _http_error(err):
        if request.path.startswith("/api/"):
            msg = {404: "Not found", 405: "Not allowed", 413: "File is too large"}.get(err.code, err.description)
            return jsonify(error=msg), err.code
        return err

    @app.errorhandler(Exception)
    def _unhandled(err):
        log.exception("Unhandled error on %s", request.path)
        return jsonify(error="Something went wrong. Please try again; if it repeats, tell the admin."), 500

    @app.after_request
    def _headers(resp):
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        resp.headers.setdefault("Referrer-Policy", "same-origin")
        resp.headers.setdefault("Permissions-Policy", "microphone=(self), camera=()")
        resp.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; "
            "connect-src 'self'; frame-src 'self' blob:; object-src 'self'; base-uri 'self'; form-action 'self'")
        if request.path.startswith("/api/"):
            resp.headers.setdefault("Cache-Control", "no-store")
        return _compress(resp)

    # ---- gzip: the app's code, styles and data are ~4x smaller over Wi-Fi / mobile data (phones all accept it)
    gz_cache = {}  # (path, etag) -> compressed bytes, for the app's own files

    def _compress(resp):
        mt = resp.mimetype or ""
        if (resp.status_code != 200 or "Content-Encoding" in resp.headers
                or "gzip" not in request.headers.get("Accept-Encoding", "").lower()
                or not (mt.startswith("text/") or mt in ("application/javascript", "application/json",
                                                         "image/svg+xml", "application/manifest+json"))):
            return resp
        resp.direct_passthrough = False  # files are streamed by default; read them to compress
        etag = resp.headers.get("ETag")
        key = (request.path, etag) if etag and request.path.startswith("/static/") else None
        body = gz_cache.get(key) if key else None
        if body is None:
            data = resp.get_data()
            if len(data) < 1024:
                return resp
            body = gzip.compress(data, compresslevel=6)
            if key:
                if len(gz_cache) > 500:
                    gz_cache.clear()
                gz_cache[key] = body
        resp.set_data(body)
        resp.headers["Content-Encoding"] = "gzip"
        resp.headers["Content-Length"] = str(len(body))
        resp.vary.add("Accept-Encoding")
        return resp

    # ---- the page shell and the "install app" manifest carry the ACTIVE company's name, logo and colours
    with open(os.path.join(app.static_folder, "index.html"), encoding="utf-8") as f:
        index_tpl = f.read()

    def _brand():
        from .settings_store import THEMES, get_settings
        try:
            s = get_settings()
        except Exception:  # never fail to open the app over branding
            log.exception("Could not read company settings for the page")
            s = {"company_name": "Business Manager", "theme": "teak", "company_id": None, "has_logo": False}
        theme = s.get("theme") if s.get("theme") in THEMES else "teak"
        logo = s.get("logo_url") if s.get("has_logo") else None
        return {"company": s.get("company_name") or "Business Manager", "palette": theme, "color": THEMES[theme][2],
                "logo": logo}

    @app.get("/")
    def index():
        from markupsafe import escape
        b = _brand()
        html = (index_tpl.replace("{{company}}", str(escape(b["company"])))
                .replace("{{palette}}", b["palette"]).replace("{{theme_color}}", b["color"])
                .replace("{{icon}}", b["logo"] or "/static/img/logo.svg")
                .replace("{{touch_icon}}", b["logo"] or "/static/img/icon-192.png"))
        resp = app.response_class(html, mimetype="text/html")
        resp.headers["Cache-Control"] = "no-cache"
        return resp

    @app.get("/manifest.webmanifest")
    def manifest():
        b = _brand()
        icons = ([{"src": b["logo"], "sizes": "any", "purpose": "any"}] if b["logo"] else []) + [
            {"src": "/static/img/icon-192.png", "sizes": "192x192", "type": "image/png"},
            {"src": "/static/img/logo.png", "sizes": "480x480", "type": "image/png"}]
        short = ""
        for word in b["company"].split():  # phone home-screen label: whole words, about 15 letters
            if short and len(short) + 1 + len(word) > 15:
                break
            short = f"{short} {word}".strip()
        body = {"name": b["company"], "short_name": short[:15] or b["company"][:15], "start_url": "/", "display": "standalone",
                "background_color": "#FFFFFF", "theme_color": b["color"], "icons": icons}
        resp = jsonify(body)
        resp.mimetype = "application/manifest+json"
        resp.headers["Cache-Control"] = "no-cache"
        return resp

    return app
