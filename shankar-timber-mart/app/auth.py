"""Authentication, sessions, CSRF, role/permission checks and the audit trail."""
import json
import os
import secrets
import time
from datetime import timedelta
from functools import wraps

from flask import Blueprint, current_app, g, jsonify, request, session
from werkzeug.security import check_password_hash, generate_password_hash

from .db import get_db, row, scalar, tx
from .util import ApiError, clean_text, now, now_str

bp = Blueprint("auth", __name__, url_prefix="/api/auth")

PERM_FIELDS = ["perm_view_all_customers", "perm_edit_customers", "perm_discount",
               "perm_create_invoice", "perm_record_payment", "perm_view_reports"]
MAX_FAILS = 5
WEAK_DEFAULTS = {"Admin@123", "Employee@123"}
LOCK_MINUTES = 15


def hash_password(pw):
    return generate_password_hash(pw, method="pbkdf2:sha256:600000")


def validate_password(pw, field="password"):
    if not pw or len(pw) < 8:
        raise ApiError("Password must be at least 8 characters", field=field)
    if len(pw) > 128:
        raise ApiError("Password is too long", field=field)
    if pw.isdigit() or pw.isalpha():
        raise ApiError("Use both letters and numbers in the password", field=field)


def public_user(u):
    if not u:
        return None
    data = {k: u[k] for k in ("id", "username", "full_name", "phone", "role", "is_active", "theme", "lang",
                              "max_discount_pct", "created_at", "last_login_at")}
    for p in PERM_FIELDS:
        data[p] = bool(u[p]) or u["role"] == "admin"
    if u["role"] == "admin":
        data["max_discount_pct"] = 100
    return data


def client_ip():
    return (request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
            if current_app.config.get("TRUST_PROXY") else None) or request.remote_addr or ""


def audit(action, entity=None, entity_id=None, summary=None, details=None, conn=None, user=None):
    conn = conn or get_db()
    user = user if user is not None else getattr(g, "user", None)
    conn.execute(
        "INSERT INTO audit_log(user_id, username, action, entity, entity_id, summary, details, ip, created_at)"
        " VALUES (?,?,?,?,?,?,?,?,?)",
        (user["id"] if user else None, user["username"] if user else None, action, entity, entity_id,
         summary, json.dumps(details, default=str, ensure_ascii=False) if details is not None else None,
         client_ip(), now_str()))


def diff(before, after, keys):
    changes = {}
    for k in keys:
        b, a = before.get(k), after.get(k)
        if (b if b != "" else None) != (a if a != "" else None):
            changes[k] = {"from": b, "to": a}
    return changes


# ------------------------------------------------------------------ request guards
PUBLIC_ENDPOINTS = {"auth.login", "auth.csrf", "api.health", "api.public_meta", "api.logo"}


def load_user():
    g.user = None
    uid = session.get("uid")
    if not uid:
        return
    idle = current_app.config["SESSION_IDLE_MINUTES"] * 60
    last = session.get("last", 0)
    if last and time.time() - last > idle:
        session.clear()
        return
    u = row(get_db(), "SELECT * FROM users WHERE id = ?", (uid,))
    if not u or not u["is_active"] or u["session_version"] != session.get("sv"):
        session.clear()
        return
    g.user = u
    if time.time() - last > 60:
        session["last"] = time.time()


def guard_api():
    """Registered as before_request for /api routes."""
    if not request.path.startswith("/api/"):
        return None
    if request.path.startswith("/api/wa-sender/"):
        return None  # the WhatsApp sender program: no login, it proves itself with its own key (followups.py)
    load_user()
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        # JSON-only APIs + double-submit token defeat CSRF (form posts cannot set these).
        is_upload = request.endpoint == "admin.upload_logo"
        has_body = bool(request.content_length) or request.headers.get("Transfer-Encoding") == "chunked"
        if not is_upload and has_body and request.mimetype != "application/json":
            raise ApiError("Request must be JSON", status=415)
        if request.endpoint != "auth.login":
            token = request.headers.get("X-CSRF-Token", "")
            if not token or not secrets.compare_digest(token, session.get("csrf", "")):
                raise ApiError("Your session expired. Please refresh the page.", status=403, code="csrf")
    if request.endpoint in PUBLIC_ENDPOINTS:
        return None
    if g.user is None:
        raise ApiError("Please log in", status=401, code="auth")
    return None


def login_required(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        if not getattr(g, "user", None):
            raise ApiError("Please log in", status=401, code="auth")
        return fn(*a, **kw)
    return wrapper


def admin_required(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        if not getattr(g, "user", None):
            raise ApiError("Please log in", status=401, code="auth")
        if g.user["role"] != "admin":
            raise ApiError("Only the admin can do this", status=403, code="forbidden")
        return fn(*a, **kw)
    return wrapper


def has_perm(perm, user=None):
    u = user or g.user
    return u["role"] == "admin" or bool(u.get(perm))


def require_perm(perm, message="You do not have permission for this"):
    if not has_perm(perm):
        raise ApiError(message, status=403, code="forbidden")


# ------------------------------------------------------------------ endpoints
@bp.get("/csrf")
def csrf():
    if "csrf" not in session:
        session["csrf"] = secrets.token_urlsafe(32)
    return jsonify(csrf=session["csrf"], user=public_user(g.user) if g.user else None,
                   weak_password=bool(session.get("weak_pw")))


@bp.post("/login")
def login():
    data = request.get_json(silent=True) or {}
    username = clean_text(data.get("username"), "username", required=True, max_len=60, label="Username")
    password = data.get("password") or ""
    if not password:
        raise ApiError("Please enter your password", field="password")
    conn = get_db()
    # Locking out after wrong passwords is OFF unless LOGIN_LOCKOUT=1 is set on the server
    # (wrong attempts are still refused and recorded either way).
    if os.environ.get("LOGIN_LOCKOUT", "0") == "1":
        since = (now() - timedelta(minutes=LOCK_MINUTES)).strftime("%Y-%m-%d %H:%M:%S")
        fails = scalar(conn, "SELECT COUNT(*) FROM login_attempts WHERE username = ? COLLATE NOCASE AND success = 0"
                             " AND created_at >= ?", (username, since))
        ip_fails = scalar(conn, "SELECT COUNT(*) FROM login_attempts WHERE ip = ? AND success = 0 AND created_at >= ?",
                          (request.remote_addr or "", since))
        if fails >= MAX_FAILS or ip_fails >= MAX_FAILS * 4:
            raise ApiError(f"Too many wrong attempts. Please wait {LOCK_MINUTES} minutes and try again.",
                           status=429, code="locked")
    u = row(conn, "SELECT * FROM users WHERE username = ? COLLATE NOCASE", (username,))
    ok = bool(u) and check_password_hash(u["password_hash"], password)
    success = ok and bool(u["is_active"])
    with tx(conn):
        conn.execute("INSERT INTO login_attempts(username, ip, success, created_at) VALUES (?,?,?,?)",
                     (username, request.remote_addr or "", 1 if success else 0, now_str()))
        if success:
            conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (now_str(), u["id"]))
            audit("login", "user", u["id"], f"{u['username']} logged in", conn=conn, user=u)
    if ok and not u["is_active"]:
        raise ApiError("Your account is deactivated. Please contact the admin.", status=403, code="inactive")
    if not ok:
        raise ApiError("Wrong username or password", status=401, field="password")
    session.clear()
    session.permanent = True
    session["uid"] = u["id"]
    session["sv"] = u["session_version"]
    session["csrf"] = secrets.token_urlsafe(32)
    session["last"] = time.time()
    session["weak_pw"] = password in WEAK_DEFAULTS
    g.user = row(conn, "SELECT * FROM users WHERE id = ?", (u["id"],))
    return jsonify(user=public_user(g.user), csrf=session["csrf"], weak_password=session["weak_pw"])


@bp.post("/logout")
def logout():
    if g.user:
        with tx():
            audit("logout", "user", g.user["id"], f"{g.user['username']} logged out")
    session.clear()
    session["csrf"] = secrets.token_urlsafe(32)
    return jsonify(ok=True, csrf=session["csrf"])


@bp.get("/me")
@login_required
def me():
    return jsonify(user=public_user(g.user), weak_password=bool(session.get("weak_pw")))


@bp.post("/change-password")
@login_required
def change_password():
    data = request.get_json(silent=True) or {}
    if not check_password_hash(g.user["password_hash"], data.get("current_password") or ""):
        raise ApiError("Current password is wrong", field="current_password")
    new = data.get("new_password") or ""
    validate_password(new, "new_password")
    if new == data.get("current_password"):
        raise ApiError("New password must be different", field="new_password")
    conn = get_db()
    with tx(conn):
        conn.execute("UPDATE users SET password_hash = ?, session_version = session_version + 1, updated_at = ?"
                     " WHERE id = ?", (hash_password(new), now_str(), g.user["id"]))
        audit("password_change", "user", g.user["id"], "Changed own password", conn=conn)
    u = row(conn, "SELECT * FROM users WHERE id = ?", (g.user["id"],))
    session["sv"] = u["session_version"]
    session["weak_pw"] = False
    return jsonify(ok=True)


@bp.patch("/prefs")
@login_required
def prefs():
    data = request.get_json(silent=True) or {}
    theme = data.get("theme", g.user["theme"])
    lang = data.get("lang", g.user["lang"])
    if theme not in ("light", "dark", "system"):
        raise ApiError("Theme not valid", field="theme")
    if lang not in ("en", "both"):
        raise ApiError("Language option not valid", field="lang")
    conn = get_db()
    with tx(conn):
        conn.execute("UPDATE users SET theme = ?, lang = ? WHERE id = ?", (theme, lang, g.user["id"]))
    return jsonify(ok=True, theme=theme, lang=lang)
