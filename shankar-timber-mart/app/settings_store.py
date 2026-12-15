"""Company profiles and their settings.

The app can hold several company profiles (name, address, GSTIN, bank, bill numbering, terms, logo, colour theme).
One of them is the *active* company: new estimates, bills and receipts are issued under it, and the screens use its
name, logo and theme. Customers, products and prices are shared by every company.

Each company's settings live as JSON in `companies.settings_json` (missing keys fall back to DEFAULTS).
The logo is kept in the database (base64), so it also survives on hosts without a lasting disk (e.g. Vercel).
"""
import base64
import json
import os

from flask import g, has_app_context

from .db import get_db, row, rows

DEFAULTS = {
    "company_name": "SHANKAR TIMBER MART",
    "company_tagline": "Finest Quality Products",
    "address_line1": "178-C, Mettupalayam Road",
    "address_line2": "",
    "city": "Coimbatore",
    "pincode": "",
    "state": "Tamil Nadu",
    "state_code": "33",
    "phones": "98422 12578, 98422 12576",
    "whatsapp_number": "",                     # the company WhatsApp that sends the automatic follow-ups
    "email": "info@shankartimbermart.com",
    "website": "www.shankartimbermart.com",
    "gstin": "",
    "pan": "",
    "bank_name": "",
    "bank_account_name": "",
    "bank_account_no": "",
    "bank_ifsc": "",
    "bank_branch": "",
    "upi_id": "",
    "estimate_prefix": "EST",
    "invoice_prefix": "INV",
    "receipt_prefix": "RCT",
    "customer_prefix": "STM-C-",
    "estimate_validity_days": "15",
    "invoice_due_days": "0",
    "round_off": "1",
    "estimate_terms": "1. Prices are valid till the date shown above.\n2. Transport, loading/unloading and installation are charged extra unless listed.\n3. Sizes are nominal; final billing is on actual measurement.\n4. Goods once cut to size cannot be returned.",
    "invoice_terms": "1. Goods once sold will not be taken back or exchanged.\n2. Please check the material at the time of delivery.\n3. Subject to Coimbatore jurisdiction.",
    "receipt_note": "Thank you for your payment.",
    "default_gst_rate": "18",
    "theme": "teak",
}

# Colour themes a company can choose (the screens and the printed bills follow it).
# key -> (label, Tamil label, main colour used on PDFs / the phone's title bar)
THEMES = {
    "teak": ("Teak wood", "தேக்கு", "#7A4E2D"),
    "ocean": ("Ocean blue", "கடல் நீலம்", "#1F5F99"),
    "forest": ("Forest green", "காடு பச்சை", "#2E6B45"),
    "royal": ("Royal purple", "அரச ஊதா", "#5B3E96"),
    "crimson": ("Crimson red", "சிவப்பு", "#9E2A2F"),
    "saffron": ("Saffron", "காவி", "#B4570F"),
    "graphite": ("Graphite", "கரி சாம்பல்", "#37474F"),
}

PUBLIC_KEYS = [k for k in DEFAULTS if not k.startswith("bank_")] + ["bank_name", "upi_id"]
LOGO_MAX = 2 * 1024 * 1024
DEFAULT_LOGO = os.path.join(os.path.dirname(__file__), "static", "img", "logo.png")


# ------------------------------------------------------------------ request cache
def _cache():
    if not has_app_context():
        return None
    if "_company_cache" not in g:
        g._company_cache = {}
    return g._company_cache


def clear_cache():
    if has_app_context():
        g.pop("_company_cache", None)


# ------------------------------------------------------------------ companies
def list_companies(conn=None):
    conn = conn or get_db()
    active = active_company_id(conn)
    out = []
    for r in rows(conn, "SELECT id, name, settings_json, logo_mime, sort_order, created_at, updated_at "
                        "FROM companies ORDER BY sort_order, id"):
        s = _merge(r["settings_json"])
        out.append({"id": r["id"], "name": r["name"], "city": s["city"], "gstin": s["gstin"], "theme": s["theme"],
                    "has_logo": bool(r["logo_mime"]), "is_active": r["id"] == active,
                    "created_at": r["created_at"], "updated_at": r["updated_at"]})
    return out


def company_exists(conn, company_id):
    try:
        cid = int(company_id)
    except (TypeError, ValueError):
        return False
    return conn.execute("SELECT 1 FROM companies WHERE id = ?", (cid,)).fetchone() is not None


def pinned_company(conn):
    """ACTIVE_COMPANY (environment, e.g. in Vercel's settings) locks this deployment to one company: its id or its
    exact name. Returns that company's id, or None when not set / not found."""
    want = (os.environ.get("ACTIVE_COMPANY") or "").strip()
    if not want:
        return None
    if want.isdigit() and company_exists(conn, want):
        return int(want)
    r = conn.execute("SELECT id FROM companies WHERE LOWER(name) = LOWER(?) ORDER BY id LIMIT 1", (want,)).fetchone()
    return r[0] if r else None


def is_pinned(conn=None):
    return pinned_company(conn or get_db()) is not None


def active_company_id(conn=None):
    conn = conn or get_db()
    cache = _cache()
    if cache is not None and "active" in cache:
        return cache["active"]
    cid = pinned_company(conn)  # a deployment locked to one company always uses it
    r = None if cid else conn.execute("SELECT value FROM settings WHERE key = 'active_company_id'").fetchone()
    if r and r[0] and company_exists(conn, r[0]):
        cid = int(r[0])
    if cid is None:
        first = conn.execute("SELECT id FROM companies ORDER BY sort_order, id LIMIT 1").fetchone()
        cid = first[0] if first else None
    if cache is not None:
        cache["active"] = cid
    return cid


def set_active_company(conn, company_id):
    conn.execute("INSERT INTO settings(key, value) VALUES('active_company_id', ?) "
                 "ON CONFLICT(key) DO UPDATE SET value = excluded.value", (str(int(company_id)),))
    clear_cache()


def _merge(settings_json):
    data = dict(DEFAULTS)
    try:
        stored = json.loads(settings_json or "{}")
    except ValueError:
        stored = {}
    for k, v in stored.items():
        if k in DEFAULTS:
            data[k] = "" if v is None else str(v)
    if data["theme"] not in THEMES:
        data["theme"] = DEFAULTS["theme"]
    return data


def get_settings(conn=None, company_id=None):
    """Settings of one company (the active one when company_id is not given), with defaults filled in.
    An unknown / deleted company falls back to the active company."""
    conn = conn or get_db()
    cid = company_id if company_id and company_exists(conn, company_id) else active_company_id(conn)
    cid = int(cid) if cid is not None else None
    cache = _cache()
    key = ("settings", cid)
    if cache is not None and key in cache:
        return dict(cache[key])
    r = row(conn, "SELECT settings_json, logo_mime, updated_at, created_at FROM companies WHERE id = ?",
            (cid,)) if cid else None
    data = _merge(r["settings_json"] if r else "{}")
    data["company_id"] = cid
    data["has_logo"] = bool(r and r["logo_mime"])
    # changes whenever the company (or its logo) is saved: logo links carry it, so browsers never show an old logo
    data["logo_url"] = (f"/api/logo?c={cid}&v={''.join(ch for ch in (r['updated_at'] or r['created_at'] or '') if ch.isdigit())}"
                        if data["has_logo"] else "/static/img/logo.png")
    if cache is not None:
        cache[key] = dict(data)
    return data


def save_settings(conn, values, company_id=None):
    cid = int(company_id or active_company_id(conn))
    current = get_settings(conn, cid)
    merged = {k: current[k] for k in DEFAULTS}
    for k, v in values.items():
        if k in DEFAULTS:
            merged[k] = "" if v is None else str(v)
    from .util import now_str
    conn.execute("UPDATE companies SET name = ?, settings_json = ?, updated_at = ? WHERE id = ?",
                 (merged["company_name"], json.dumps(merged, ensure_ascii=False), now_str(), cid))
    clear_cache()


def create_company(conn, values):
    """Adds a company profile and returns its id. `values` is a full or partial settings dict."""
    from .util import now_str
    data = {k: str(values.get(k, DEFAULTS[k]) if values.get(k) is not None else DEFAULTS[k]) for k in DEFAULTS}
    nxt = (conn.execute("SELECT COALESCE(MAX(sort_order), 0) FROM companies").fetchone()[0] or 0) + 1
    cur = conn.execute("INSERT INTO companies(name, settings_json, sort_order, created_at) VALUES (?,?,?,?)",
                       (data["company_name"], json.dumps(data, ensure_ascii=False), nxt, now_str()))
    clear_cache()
    return cur.lastrowid


# ------------------------------------------------------------------ logo
def get_logo(conn, company_id=None):
    """(bytes, mimetype) of a company's own logo, or None when it uses the default logo."""
    cid = company_id if company_id and company_exists(conn, company_id) else active_company_id(conn)
    r = row(conn, "SELECT logo_data, logo_mime FROM companies WHERE id = ?", (cid,)) if cid else None
    if not r or not r["logo_mime"] or not r["logo_data"]:
        return None
    try:
        return base64.b64decode(r["logo_data"]), r["logo_mime"]
    except ValueError:
        return None


def set_logo(conn, company_id, data=None, mime=None):
    from .util import now_str
    conn.execute("UPDATE companies SET logo_data = ?, logo_mime = ?, updated_at = ? WHERE id = ?",
                 (base64.b64encode(data).decode("ascii") if data else None, mime if data else None, now_str(),
                  int(company_id)))
    clear_cache()


def logo_mime(raw):
    if raw[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if raw[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    return None


# ------------------------------------------------------------------ first start / upgrade
def migrate_companies(conn, upload_dir=None):
    """Creates the first company from the old single-company settings (and logo file) when there is none yet.
    Safe to run on every start."""
    if conn.execute("SELECT COUNT(*) FROM companies").fetchone()[0]:
        return
    old = {r["key"]: r["value"] for r in rows(conn, "SELECT key, value FROM settings")}
    cid = create_company(conn, {k: old[k] for k in DEFAULTS if old.get(k) is not None})
    logo_file = old.get("logo_file")
    if upload_dir and logo_file:
        p = os.path.join(upload_dir, os.path.basename(logo_file))
        if os.path.exists(p):
            with open(p, "rb") as f:
                raw = f.read(LOGO_MAX + 1)
            if len(raw) <= LOGO_MAX and logo_mime(raw):
                set_logo(conn, cid, raw, logo_mime(raw))
    # estimate / bill / receipt numbering continues where it was, now counted per company
    # (customers are shared by all companies, so their ID counter stays shared too)
    for name in ("estimate", "invoice", "receipt"):
        conn.execute("UPDATE counters SET name = ? WHERE name = ?", (f"{name}#{cid}", name))
    set_active_company(conn, cid)
    for table in ("estimates", "invoices", "payments"):
        conn.execute(f"UPDATE {table} SET company_id = ? WHERE company_id IS NULL", (cid,))
