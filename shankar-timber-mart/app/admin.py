"""Admin-only APIs: users, catalogue & prices, settings, audit, recycle bin, backup/export."""
import csv
import io
import json
import os
import re
import sqlite3
import tempfile

from flask import Blueprint, Response, g, jsonify, request, send_file

from .auth import PERM_FIELDS, audit, diff, hash_password, public_user, validate_password
from .db import get_db, is_pg, row, rows, scalar, tx
from .settings_store import (DEFAULTS, LOGO_MAX, PUBLIC_KEYS, THEMES, active_company_id, clear_cache, company_exists,
                             create_company, get_settings, is_pinned, list_companies, logo_mime, save_settings,
                             set_active_company, set_logo)
from .util import (ApiError, D, clean_text, model_key, normalize_gstin, normalize_model_no, normalize_phone, now_str,
                   r2, resolve_state, to_bool)

bp = Blueprint("admin", __name__, url_prefix="/api/admin")

ICONS = ["logs", "layers", "door", "window", "sofa", "saw", "truck", "box", "hammer", "paint", "ruler", "tools"]
UNITS = ["nos", "pcs", "sheet", "set", "sqft", "cft", "rft", "kg", "trip", "day", "hour", "project", "lot"]
GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40]


@bp.before_request
def _only_admin():
    from flask import g as _g
    if not getattr(_g, "user", None):
        raise ApiError("Please log in", status=401, code="auth")
    if _g.user["role"] != "admin":
        raise ApiError("Only the admin can do this", status=403, code="forbidden")


# ------------------------------------------------------------------ users
def _user_payload(data, existing=None):
    out = {}
    out["full_name"] = clean_text(data.get("full_name"), "full_name", required=True, max_len=80, label="Full name")
    uname = clean_text(data.get("username") if existing is None else existing["username"], "username",
                       required=True, max_len=40, label="Username").lower()
    if not all(ch.isalnum() or ch in "._-" for ch in uname) or len(uname) < 3:
        raise ApiError("Username: at least 3 letters/numbers (no spaces)", field="username")
    out["username"] = uname
    out["phone"] = normalize_phone(data.get("phone"), "phone", required=False)
    role = data.get("role", existing["role"] if existing else "employee")
    if role not in ("admin", "employee"):
        raise ApiError("Role must be admin or employee", field="role")
    out["role"] = role
    for p in PERM_FIELDS:
        out[p] = 1 if to_bool(data.get(p, existing[p] if existing else p in (
            "perm_view_all_customers", "perm_edit_customers", "perm_create_invoice", "perm_record_payment"))) else 0
    mdp = D(data.get("max_discount_pct", existing["max_discount_pct"] if existing else 0), field="max_discount_pct")
    if mdp < 0 or mdp > 100:
        raise ApiError("Max discount must be between 0 and 100", field="max_discount_pct")
    out["max_discount_pct"] = float(mdp)
    out["is_active"] = 1 if to_bool(data.get("is_active", existing["is_active"] if existing else True)) else 0
    return out


@bp.get("/users")
def list_users():
    conn = get_db()
    users = rows(conn, "SELECT * FROM users ORDER BY role, full_name")
    out = []
    for u in users:
        pu = public_user(u)
        for p in PERM_FIELDS:
            pu[p] = bool(u[p])
        pu["max_discount_pct"] = u["max_discount_pct"]
        pu["estimates"] = scalar(conn, "SELECT COUNT(*) FROM estimates WHERE created_by = ? AND is_deleted = 0",
                                 (u["id"],))
        out.append(pu)
    return jsonify(users=out)


@bp.post("/users")
def create_user():
    data = request.get_json(silent=True) or {}
    u = _user_payload(data)
    pw = data.get("password") or ""
    validate_password(pw)
    conn = get_db()
    with tx(conn):
        if row(conn, "SELECT id FROM users WHERE username = ? COLLATE NOCASE", (u["username"],)):
            raise ApiError("This username is already taken", status=409, field="username")
        cols = list(u.keys())
        uid = conn.execute(f"INSERT INTO users({', '.join(cols)}, password_hash, created_at) VALUES "
                           f"({', '.join('?' for _ in cols)}, ?, ?)",
                           [u[c] for c in cols] + [hash_password(pw), now_str()]).lastrowid
        audit("user_create", "user", uid, f"Created {u['role']} account {u['username']}",
              {k: u[k] for k in cols}, conn=conn)
    return jsonify(user=public_user(row(conn, "SELECT * FROM users WHERE id = ?", (uid,)))), 201


@bp.put("/users/<int:uid>")
def update_user(uid):
    data = request.get_json(silent=True) or {}
    conn = get_db()
    before = row(conn, "SELECT * FROM users WHERE id = ?", (uid,))
    if not before:
        raise ApiError("User not found", status=404)
    u = _user_payload(data, before)
    if uid == g.user["id"] and (u["role"] != "admin" or not u["is_active"]):
        raise ApiError("You cannot remove your own admin access or deactivate yourself", status=409)
    if before["role"] == "admin" and (u["role"] != "admin" or not u["is_active"]):
        if scalar(conn, "SELECT COUNT(*) FROM users WHERE role = 'admin' AND is_active = 1 AND id <> ?", (uid,)) == 0:
            raise ApiError("At least one active admin is required", status=409)
    cols = [c for c in u if c != "username"]
    changes = diff(before, u, cols)
    with tx(conn):
        bump = ", session_version = session_version + 1" if (not u["is_active"] or u["role"] != before["role"]) else ""
        conn.execute(f"UPDATE users SET {', '.join(c + ' = ?' for c in cols)}, updated_at = ?{bump} WHERE id = ?",
                     [u[c] for c in cols] + [now_str(), uid])
        if changes:
            act = "user_update"
            if "is_active" in changes:
                act = "user_activate" if u["is_active"] else "user_deactivate"
            audit(act, "user", uid, f"Updated user {before['username']}", changes, conn=conn)
    return jsonify(user=public_user(row(conn, "SELECT * FROM users WHERE id = ?", (uid,))))


@bp.post("/users/<int:uid>/reset-password")
def reset_password(uid):
    data = request.get_json(silent=True) or {}
    conn = get_db()
    u = row(conn, "SELECT * FROM users WHERE id = ?", (uid,))
    if not u:
        raise ApiError("User not found", status=404)
    pw = data.get("password") or ""
    validate_password(pw)
    with tx(conn):
        conn.execute("UPDATE users SET password_hash = ?, session_version = session_version + 1, updated_at = ? "
                     "WHERE id = ?", (hash_password(pw), now_str(), uid))
        audit("user_password_reset", "user", uid, f"Reset password for {u['username']}", conn=conn)
    return jsonify(ok=True)


# ------------------------------------------------------------------ catalogue
def _price(v, field):
    if v in (None, ""):
        return None
    d = r2(D(v, field=field))
    if d < 0:
        raise ApiError("Price cannot be negative", field=field)
    if d > 100000000:
        raise ApiError("Price is too large", field=field)
    return float(d)


def _check_price_rules(mode, price, pmin, pmax, prefix=""):
    if pmin is not None and pmax is not None and pmin > pmax:
        raise ApiError("Minimum price cannot be more than maximum price", field=prefix + "min_price")
    if mode == "range" and price is not None and pmin is not None and pmax is not None \
            and not (pmin <= price <= pmax):
        raise ApiError("Default price must be within the min–max range", field=prefix + "price")


@bp.get("/meta")
def admin_meta():
    return jsonify(icons=ICONS, units=UNITS, gst_rates=GST_RATES)


@bp.post("/categories")
def create_category():
    return _save_category(None)


@bp.put("/categories/<int:cid>")
def update_category(cid):
    return _save_category(cid)


def _save_category(cid):
    data = request.get_json(silent=True) or {}
    conn = get_db()
    before = row(conn, "SELECT * FROM categories WHERE id = ?", (cid,)) if cid else None
    if cid and not before:
        raise ApiError("Category not found", status=404)
    c = {
        "name": clean_text(data.get("name"), "name", required=True, max_len=60, label="Category name"),
        "name_ta": clean_text(data.get("name_ta"), "name_ta", max_len=60),
        "icon": data.get("icon") if data.get("icon") in ICONS else "box",
        "kind": data.get("kind") if data.get("kind") in ("goods", "service") else "goods",
        "description": clean_text(data.get("description"), "description", max_len=300),
        "sort_order": int(data.get("sort_order") or 0),
        "is_active": 1 if to_bool(data.get("is_active", True)) else 0,
    }
    with tx(conn):
        dup = row(conn, "SELECT id FROM categories WHERE name = ? COLLATE NOCASE AND id <> ?", (c["name"], cid or 0))
        if dup:
            raise ApiError("A category with this name already exists", status=409, field="name")
        cols = list(c.keys())
        if cid:
            conn.execute(f"UPDATE categories SET {', '.join(k + ' = ?' for k in cols)}, updated_at = ? WHERE id = ?",
                         [c[k] for k in cols] + [now_str(), cid])
            audit("category_update", "category", cid, f"Edited category {c['name']}", diff(before, c, cols), conn=conn)
        else:
            cid = conn.execute(f"INSERT INTO categories({', '.join(cols)}, created_at) VALUES "
                               f"({', '.join('?' for _ in cols)}, ?)", [c[k] for k in cols] + [now_str()]).lastrowid
            audit("category_create", "category", cid, f"Created category {c['name']}", c, conn=conn)
    return jsonify(category=row(conn, "SELECT * FROM categories WHERE id = ?", (cid,)))


PRODUCT_COLS = ["category_id", "name", "name_ta", "model_no", "subcategory", "description", "unit", "pricing_basis", "price_mode",
                "price", "min_price", "max_price", "hsn", "gst_rate", "options_json", "features", "keywords",
                "sort_order", "is_active"]


def _product_payload(conn, data):
    p = {}
    try:
        p["category_id"] = int(data.get("category_id"))
    except (TypeError, ValueError):
        raise ApiError("Choose a category", field="category_id")
    if not row(conn, "SELECT id FROM categories WHERE id = ?", (p["category_id"],)):
        raise ApiError("Category not found", field="category_id")
    p["name"] = clean_text(data.get("name"), "name", required=True, max_len=100, label="Product name")
    p["name_ta"] = clean_text(data.get("name_ta"), "name_ta", max_len=100)
    p["model_no"] = normalize_model_no(data.get("model_no"))
    p["subcategory"] = clean_text(data.get("subcategory"), "subcategory", max_len=60)
    p["description"] = clean_text(data.get("description"), "description", max_len=500)
    unit = clean_text(data.get("unit") or "nos", "unit", max_len=20).lower()
    p["unit"] = unit
    p["pricing_basis"] = data.get("pricing_basis") if data.get("pricing_basis") in ("unit", "sqft", "cft", "rft") \
        else "unit"
    p["price_mode"] = data.get("price_mode") if data.get("price_mode") in ("fixed", "range") else "fixed"
    p["price"] = _price(data.get("price"), "price")
    p["min_price"] = _price(data.get("min_price"), "min_price")
    p["max_price"] = _price(data.get("max_price"), "max_price")
    _check_price_rules(p["price_mode"], p["price"], p["min_price"], p["max_price"])
    hsn = clean_text(data.get("hsn"), "hsn", max_len=10)
    if hsn and not (hsn.isdigit() and len(hsn) in (4, 6, 8)):
        raise ApiError("HSN/SAC code must be 4, 6 or 8 digits", field="hsn")
    p["hsn"] = hsn
    gst = float(D(data.get("gst_rate"), field="gst_rate", default=18))
    if gst not in GST_RATES:
        raise ApiError(f"GST rate must be one of {', '.join(str(r) for r in GST_RATES)}", field="gst_rate")
    p["gst_rate"] = gst
    opts = data.get("options") if "options" in data else json.loads(data.get("options_json") or "{}")
    if not isinstance(opts, dict):
        raise ApiError("Options are not valid", field="options")
    clean = {}
    for k, v in opts.items():
        k = str(k).strip()[:40]
        if not k:
            continue
        if k == "sizes":
            sizes = []
            for s in (v or [])[:20]:
                try:
                    a, b = float(s[0]), float(s[1])
                except (TypeError, ValueError, IndexError):
                    raise ApiError("Sizes must be pairs of numbers like 8 x 4", field="options")
                if a <= 0 or b <= 0:
                    raise ApiError("Sizes must be more than zero", field="options")
                sizes.append([a, b])
            if sizes:
                clean["sizes"] = sizes
        else:
            vals = [str(x).strip()[:60] for x in (v or []) if str(x).strip()][:30]
            if vals:
                clean[k] = vals
    p["options_json"] = json.dumps(clean, ensure_ascii=False)
    p["features"] = clean_text(data.get("features"), "features", max_len=500)
    p["keywords"] = clean_text(data.get("keywords"), "keywords", max_len=300)
    p["sort_order"] = int(data.get("sort_order") or 0)
    p["is_active"] = 1 if to_bool(data.get("is_active", True)) else 0
    return p


def _save_variants(conn, pid, variants, product_mode):
    """Upsert variants by id; variants missing from the list are deactivated (or deleted if never used)."""
    if variants is None:
        return {}
    seen, changes = set(), {}
    names = set()
    for i, v in enumerate(variants[:60]):
        name = clean_text(v.get("name"), f"variants.{i}.name", required=True, max_len=60, label="Option name")
        if name.lower() in names:
            raise ApiError(f"Option '{name}' is listed twice", field=f"variants.{i}.name")
        names.add(name.lower())
        vals = {"name": name, "price": _price(v.get("price"), f"variants.{i}.price"),
                "min_price": _price(v.get("min_price"), f"variants.{i}.min_price"),
                "max_price": _price(v.get("max_price"), f"variants.{i}.max_price"),
                "sort_order": i, "is_active": 1 if to_bool(v.get("is_active", True)) else 0}
        _check_price_rules(product_mode, vals["price"], vals["min_price"], vals["max_price"], f"variants.{i}.")
        vid = v.get("id")
        before = row(conn, "SELECT * FROM variants WHERE id = ? AND product_id = ?", (vid, pid)) if vid else None
        if before:
            ch = diff(before, vals, ["name", "price", "min_price", "max_price", "is_active"])
            if ch:
                changes[f"option:{before['name']}"] = ch
            conn.execute("UPDATE variants SET name=?, price=?, min_price=?, max_price=?, sort_order=?, is_active=? "
                         "WHERE id = ?", (vals["name"], vals["price"], vals["min_price"], vals["max_price"],
                                          vals["sort_order"], vals["is_active"], vid))
            seen.add(vid)
        else:
            ex = row(conn, "SELECT id FROM variants WHERE product_id = ? AND name = ? COLLATE NOCASE", (pid, name))
            if ex:
                conn.execute("UPDATE variants SET price=?, min_price=?, max_price=?, sort_order=?, is_active=? "
                             "WHERE id = ?", (vals["price"], vals["min_price"], vals["max_price"], vals["sort_order"],
                                              vals["is_active"], ex["id"]))
                seen.add(ex["id"])
            else:
                nid = conn.execute("INSERT INTO variants(product_id, name, price, min_price, max_price, sort_order,"
                                   " is_active) VALUES (?,?,?,?,?,?,?)",
                                   (pid, name, vals["price"], vals["min_price"], vals["max_price"], vals["sort_order"],
                                    vals["is_active"])).lastrowid
                seen.add(nid)
                changes[f"option:{name}"] = {"from": None, "to": vals}
    for old in rows(conn, "SELECT * FROM variants WHERE product_id = ?", (pid,)):
        if old["id"] in seen:
            continue
        used = scalar(conn, "SELECT COUNT(*) FROM doc_items WHERE variant_id = ?", (old["id"],))
        if used:
            conn.execute("UPDATE variants SET is_active = 0 WHERE id = ?", (old["id"],))
        else:
            conn.execute("DELETE FROM variants WHERE id = ?", (old["id"],))
        changes[f"option:{old['name']}"] = {"from": "present", "to": "removed"}
    return changes


@bp.post("/products")
def create_product():
    return _save_product(None)


@bp.put("/products/<int:pid>")
def update_product(pid):
    return _save_product(pid)


def _save_product(pid):
    data = request.get_json(silent=True) or {}
    conn = get_db()
    before = row(conn, "SELECT * FROM products WHERE id = ?", (pid,)) if pid else None
    if pid and not before:
        raise ApiError("Product not found", status=404)
    p = _product_payload(conn, data)
    with tx(conn):
        dup = row(conn, "SELECT id FROM products WHERE category_id = ? AND name = ? COLLATE NOCASE AND id <> ?",
                  (p["category_id"], p["name"], pid or 0))
        if dup:
            raise ApiError("A product with this name already exists in this category", status=409, field="name")
        if p["model_no"]:
            key = model_key(p["model_no"])
            for other in rows(conn, "SELECT id, name, model_no FROM products WHERE model_no IS NOT NULL "
                                    "AND model_no <> '' AND id <> ?", (pid or 0,)):
                if model_key(other["model_no"]) == key:
                    raise ApiError(f"Model number {other['model_no']} is already used by {other['name']}",
                                   status=409, field="model_no")
        cols = PRODUCT_COLS
        if pid:
            conn.execute(f"UPDATE products SET {', '.join(c + ' = ?' for c in cols)}, updated_at = ? WHERE id = ?",
                         [p[c] for c in cols] + [now_str(), pid])
            changes = diff(before, p, cols)
        else:
            pid = conn.execute(f"INSERT INTO products({', '.join(cols)}, created_at) VALUES "
                               f"({', '.join('?' for _ in cols)}, ?)", [p[c] for c in cols] + [now_str()]).lastrowid
            changes = {c: {"from": None, "to": p[c]} for c in cols}
        changes.update(_save_variants(conn, pid, data.get("variants"), p["price_mode"]))
        price_keys = {"price", "min_price", "max_price", "price_mode", "gst_rate"}
        if changes:
            act = "product_create" if not before else (
                "price_change" if any(k in price_keys or k.startswith("option:") for k in changes) else "product_update")
            audit(act, "product", pid, f"{'Created' if not before else 'Edited'} product {p['name']}", changes,
                  conn=conn)
    return jsonify(product=_product_full(conn, pid))


def _product_full(conn, pid):
    p = row(conn, "SELECT p.*, c.name AS category_name, c.kind FROM products p JOIN categories c "
                  "ON c.id = p.category_id WHERE p.id = ?", (pid,))
    p["options"] = json.loads(p.pop("options_json") or "{}")
    p["variants"] = rows(conn, "SELECT * FROM variants WHERE product_id = ? ORDER BY sort_order, id", (pid,))
    p["used"] = scalar(conn, "SELECT COUNT(*) FROM doc_items WHERE product_id = ?", (pid,))
    return p


@bp.get("/products/<int:pid>")
def get_product(pid):
    conn = get_db()
    if not row(conn, "SELECT id FROM products WHERE id = ?", (pid,)):
        raise ApiError("Product not found", status=404)
    return jsonify(product=_product_full(conn, pid))


@bp.delete("/products/<int:pid>")
def delete_product(pid):
    conn = get_db()
    p = row(conn, "SELECT * FROM products WHERE id = ?", (pid,))
    if not p:
        raise ApiError("Product not found", status=404)
    used = scalar(conn, "SELECT COUNT(*) FROM doc_items WHERE product_id = ?", (pid,))
    with tx(conn):
        if used:
            conn.execute("UPDATE products SET is_active = 0, updated_at = ? WHERE id = ?", (now_str(), pid))
            audit("product_deactivate", "product", pid, f"Deactivated product {p['name']} (used in documents)",
                  conn=conn)
            return jsonify(ok=True, deactivated=True)
        conn.execute("DELETE FROM variants WHERE product_id = ?", (pid,))
        conn.execute("DELETE FROM products WHERE id = ?", (pid,))
        audit("product_delete", "product", pid, f"Deleted unused product {p['name']}", p, conn=conn)
    return jsonify(ok=True, deleted=True)


@bp.get("/price-list")
def price_list():
    conn = get_db()
    prods = rows(conn, """SELECT p.id, p.name, p.model_no, p.unit, p.pricing_basis, p.price_mode, p.price, p.min_price,
                          p.max_price, p.gst_rate, p.hsn, p.is_active, c.name AS category, c.id AS category_id
                          FROM products p JOIN categories c ON c.id = p.category_id
                          ORDER BY c.sort_order, c.name, p.sort_order, p.name""")
    var = rows(conn, "SELECT * FROM variants WHERE is_active = 1 ORDER BY product_id, sort_order, id")
    by = {}
    for v in var:
        by.setdefault(v["product_id"], []).append(v)
    for p in prods:
        p["variants"] = by.get(p["id"], [])
    return jsonify(products=prods)


@bp.put("/price-list")
def save_price_list():
    """Bulk price update: [{product_id, price_mode?, price, min_price, max_price, gst_rate?, variants:[{id, price,
    min_price, max_price}]}]"""
    data = request.get_json(silent=True) or {}
    entries = data.get("products") or []
    conn = get_db()
    changed = 0
    with tx(conn):
        for i, e in enumerate(entries[:1000]):
            p = row(conn, "SELECT * FROM products WHERE id = ?", (e.get("product_id"),))
            if not p:
                raise ApiError(f"Row {i + 1}: product not found")
            new = {
                "price_mode": e.get("price_mode") if e.get("price_mode") in ("fixed", "range") else p["price_mode"],
                "price": _price(e.get("price"), f"products.{i}.price"),
                "min_price": _price(e.get("min_price"), f"products.{i}.min_price"),
                "max_price": _price(e.get("max_price"), f"products.{i}.max_price"),
                "gst_rate": float(D(e.get("gst_rate"), default=p["gst_rate"])),
            }
            if new["gst_rate"] not in GST_RATES:
                raise ApiError(f"{p['name']}: GST rate not allowed", field=f"products.{i}.gst_rate")
            try:
                _check_price_rules(new["price_mode"], new["price"], new["min_price"], new["max_price"])
            except ApiError as err:
                raise ApiError(f"{p['name']}: {err.message}", field=f"products.{i}.{(err.field or 'price')}")
            ch = diff(p, new, list(new.keys()))
            if ch:
                conn.execute("UPDATE products SET price_mode=?, price=?, min_price=?, max_price=?, gst_rate=?, "
                             "updated_at=? WHERE id = ?", (new["price_mode"], new["price"], new["min_price"],
                                                           new["max_price"], new["gst_rate"], now_str(), p["id"]))
            for j, v in enumerate(e.get("variants") or []):
                old = row(conn, "SELECT * FROM variants WHERE id = ? AND product_id = ?", (v.get("id"), p["id"]))
                if not old:
                    continue
                nv = {"price": _price(v.get("price"), f"variants.{j}.price"),
                      "min_price": _price(v.get("min_price"), f"variants.{j}.min_price"),
                      "max_price": _price(v.get("max_price"), f"variants.{j}.max_price")}
                try:
                    _check_price_rules(new["price_mode"], nv["price"], nv["min_price"], nv["max_price"])
                except ApiError as err:
                    raise ApiError(f"{p['name']} ({old['name']}): {err.message}")
                vch = diff(old, nv, list(nv.keys()))
                if vch:
                    conn.execute("UPDATE variants SET price=?, min_price=?, max_price=? WHERE id = ?",
                                 (nv["price"], nv["min_price"], nv["max_price"], old["id"]))
                    ch[f"option:{old['name']}"] = vch
            if ch:
                changed += 1
                audit("price_change", "product", p["id"], f"Price list update: {p['name']}", ch, conn=conn)
    return jsonify(ok=True, changed=changed)


# ------------------------------------------------------------------ companies & settings
def _company_arg(conn, value=None):
    """The company a settings request is about: ?company=<id> (or a JSON company_id), else the active one."""
    raw = value if value is not None else request.args.get("company")
    if raw in (None, ""):
        return active_company_id(conn)
    if not company_exists(conn, raw):
        raise ApiError("Company not found", status=404)
    return int(raw)


COMPANY_IDENTITY_KEYS = ("company_tagline", "address_line1", "address_line2", "city", "pincode", "phones", "email",
                         "website", "gstin", "pan", "bank_name", "bank_account_name", "bank_account_no", "bank_ifsc",
                         "bank_branch", "upi_id")


def _themes():
    return [{"key": k, "label": v[0], "label_ta": v[1], "color": v[2]} for k, v in THEMES.items()]


@bp.get("/companies")
def companies_list():
    conn = get_db()
    return jsonify(companies=list_companies(conn), active_id=active_company_id(conn), themes=_themes(),
                   locked=is_pinned(conn))


@bp.post("/companies")
def companies_create():
    """Add a company. It starts as a copy of another company's settings (copy_from, default: the active one) with
    the new name, so numbering / terms / bank fields are ready to adjust; the logo starts as the default logo."""
    data = request.get_json(silent=True) or {}
    conn = get_db()
    name = clean_text(data.get("company_name") or data.get("name"), "company_name", required=True, max_len=100,
                      label="Company name")
    if scalar(conn, "SELECT COUNT(*) FROM companies WHERE LOWER(name) = LOWER(?)", (name,)):
        raise ApiError("A company with this name already exists", field="company_name")
    src = get_settings(conn, _company_arg(conn, data.get("copy_from")))
    # tax, numbering, terms and state come from the source company; its own identity (address, GSTIN, bank) does not
    values = {k: src[k] for k in DEFAULTS}
    for k in COMPANY_IDENTITY_KEYS:
        values[k] = ""
    values["company_name"] = name
    if data.get("theme") in THEMES:
        values["theme"] = data["theme"]
    with tx(conn):
        cid = create_company(conn, values)
        if to_bool(data.get("activate")):
            set_active_company(conn, cid)
        audit("company_create", "company", cid, f"Added company {name}", conn=conn)
    return jsonify(company_id=cid, companies=list_companies(conn), active_id=active_company_id(conn)), 201


@bp.post("/companies/<int:cid>/activate")
def companies_activate(cid):
    conn = get_db()
    if not company_exists(conn, cid):
        raise ApiError("Company not found", status=404)
    if is_pinned(conn) and cid != active_company_id(conn):
        raise ApiError("This installation is locked to one company (ACTIVE_COMPANY setting on the server); "
                       "it cannot be switched here", status=409)
    name = get_settings(conn, cid)["company_name"]
    with tx(conn):
        set_active_company(conn, cid)
        audit("company_switch", "company", cid, f"Switched the active company to {name}", conn=conn)
    s = get_settings(conn)
    return jsonify(companies=list_companies(conn), active_id=cid,
                   settings={k: s[k] for k in PUBLIC_KEYS if k in s} | {"company_id": cid, "has_logo": s["has_logo"],
                                                                        "logo_url": s["logo_url"]})


def _company_usage(conn, cid):
    """What deleting a company takes away with it: the estimates, bills and receipts it issued."""
    n = lambda sql: scalar(conn, sql, (cid,)) or 0  # noqa: E731
    return {"estimates": n("SELECT COUNT(*) FROM estimates WHERE company_id = ?"),
            "invoices": n("SELECT COUNT(*) FROM invoices WHERE company_id = ?"),
            "receipts": n("SELECT COUNT(*) FROM payments WHERE company_id = ?")}


def _delete_block(conn, cid):
    """Why this company cannot be deleted (None: it can)."""
    if scalar(conn, "SELECT COUNT(*) FROM companies") <= 1:
        return "This is the only company; add another company before deleting it"
    if is_pinned(conn) and cid == active_company_id(conn):
        return ("This installation is locked to this company (ACTIVE_COMPANY setting on the server); "
                "it cannot be deleted here")
    return None


@bp.get("/companies/<int:cid>/usage")
def companies_usage(cid):
    conn = get_db()
    if not company_exists(conn, cid):
        raise ApiError("Company not found", status=404)
    return jsonify(name=get_settings(conn, cid)["company_name"], is_active=cid == active_company_id(conn),
                   blocked=_delete_block(conn, cid), backup=not is_pg(conn), **_company_usage(conn, cid))


def _backup_before_delete(conn, cid):
    """A copy of the whole database just before a company is deleted (SQLite; Neon keeps its own backups)."""
    if is_pg(conn):
        return None
    from flask import current_app
    from .util import now
    folder = current_app.config.get("BACKUP_DIR")
    if not folder:
        return None
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"before_delete_company{cid}_{now().strftime('%Y%m%d_%H%M%S')}.db")
    dst = sqlite3.connect(path)
    try:
        with dst:
            conn.backup(dst)
    finally:
        dst.close()
    return os.path.basename(path)


def _delete_company_records(conn, cid):
    """Removes every estimate, bill and receipt the company issued, with their lines, follow-ups and queued WhatsApp
    messages. Customers, products and prices are shared by all companies and stay. Links from another company's
    documents to these (an estimate billed under the other company) are cleared, not deleted."""
    est = "SELECT id FROM estimates WHERE company_id = ?"
    inv = "SELECT id FROM invoices WHERE company_id = ?"
    conn.execute(f"UPDATE estimates SET invoice_id = NULL WHERE invoice_id IN ({inv})", (cid,))
    conn.execute(f"UPDATE invoices SET estimate_id = NULL WHERE estimate_id IN ({est})", (cid,))
    conn.execute(f"DELETE FROM payments WHERE company_id = ? OR invoice_id IN ({inv}) OR estimate_id IN ({est})",
                 (cid, cid, cid))
    conn.execute(f"DELETE FROM estimate_followups WHERE estimate_id IN ({est})", (cid,))
    conn.execute(f"DELETE FROM whatsapp_outbox WHERE estimate_id IN ({est})", (cid,))
    # the chat with the customer stays (it is theirs, not the company's); a PDF of these not yet sent does not go
    refs = [f"estimate:{r['id']}" for r in rows(conn, est, (cid,))] + \
           [f"invoice:{r['id']}" for r in rows(conn, inv, (cid,))]
    for i in range(0, len(refs), 400):
        part = refs[i:i + 400]
        conn.execute(f"UPDATE whatsapp_chat SET status = 'cancelled', error = 'Company deleted' WHERE status IN "
                     f"('queued','sending') AND file_ref IN ({','.join('?' * len(part))})", part)
    conn.execute(f"UPDATE whatsapp_chat SET estimate_id = NULL WHERE estimate_id IN ({est})", (cid,))
    conn.execute(f"DELETE FROM doc_items WHERE doc_type = 'estimate' AND doc_id IN ({est})", (cid,))
    conn.execute(f"DELETE FROM doc_items WHERE doc_type = 'invoice' AND doc_id IN ({inv})", (cid,))
    conn.execute("DELETE FROM invoices WHERE company_id = ?", (cid,))
    conn.execute("DELETE FROM estimates WHERE company_id = ?", (cid,))


@bp.delete("/companies/<int:cid>")
def companies_delete(cid):
    """Deletes a company profile and everything it issued. When it has estimates, bills or receipts the admin must
    type its name to confirm, and a backup of the database is made first. The active company can be deleted too:
    the next one becomes active."""
    conn = get_db()
    if not company_exists(conn, cid):
        raise ApiError("Company not found", status=404)
    blocked = _delete_block(conn, cid)
    if blocked:
        raise ApiError(blocked, status=409)
    name = get_settings(conn, cid)["company_name"]
    used = _company_usage(conn, cid)
    if sum(used.values()):
        typed = str((request.get_json(silent=True) or {}).get("confirm_name") or "").strip()
        if typed.casefold() != name.strip().casefold():
            raise ApiError(f"Type the company name “{name}” to confirm", field="confirm_name")
    backup_file = _backup_before_delete(conn, cid) if sum(used.values()) else None
    was_active = cid == active_company_id(conn)
    with tx(conn):
        _delete_company_records(conn, cid)
        conn.execute("DELETE FROM companies WHERE id = ?", (cid,))
        conn.execute("DELETE FROM counters WHERE name LIKE ?", (f"%#{cid}",))
        if was_active:
            nxt = scalar(conn, "SELECT id FROM companies ORDER BY sort_order, id LIMIT 1")
            set_active_company(conn, nxt)
        clear_cache()
        what = ", ".join(f"{v} {k}" for k, v in used.items() if v) or "no documents"
        audit("company_delete", "company", cid, f"Deleted company {name} with {what}"
              + (f" (backup {backup_file})" if backup_file else ""), conn=conn)
    return jsonify(ok=True, deleted=used, backup=backup_file, was_active=was_active,
                   companies=list_companies(conn), active_id=active_company_id(conn))


@bp.get("/settings")
def get_all_settings():
    conn = get_db()
    cid = _company_arg(conn)
    return jsonify(settings=get_settings(conn, cid), company_id=cid, is_active=cid == active_company_id(conn),
                   themes=_themes())


@bp.put("/settings")
def put_settings():
    data = request.get_json(silent=True) or {}
    conn = get_db()
    cid = _company_arg(conn, request.args.get("company") or data.get("company_id"))
    before = get_settings(conn, cid)
    new = dict(before)
    for k in DEFAULTS:
        if k in data:
            new[k] = clean_text(data[k], k, max_len=2000 if "terms" in k else 200)
    new["company_name"] = clean_text(new["company_name"], "company_name", required=True, max_len=100,
                                     label="Company name")
    if scalar(conn, "SELECT COUNT(*) FROM companies WHERE LOWER(name) = LOWER(?) AND id <> ?",
              (new["company_name"], cid)):
        raise ApiError("Another company already has this name", field="company_name")
    new["phones"] = re.sub(r"\s*,\s*", ", ", new["phones"].strip().strip(","))
    if not re.fullmatch(r"[\d ,+\-]*", new["phones"]):
        raise ApiError("Phone numbers can contain only numbers (separate two numbers with a comma)", field="phones")
    wa = re.sub(r"\D", "", new.get("whatsapp_number") or "")
    if len(wa) == 12 and wa.startswith("91"):
        wa = wa[2:]
    if wa and not re.fullmatch(r"[6-9]\d{9}", wa):
        raise ApiError("Enter the 10-digit WhatsApp mobile number", field="whatsapp_number")
    new["whatsapp_number"] = wa
    new["gstin"] = normalize_gstin(new["gstin"])
    new["state"], new["state_code"] = resolve_state(new.get("state"), new.get("state_code") if not data.get("state")
                                                    else None)
    if new["gstin"] and new["gstin"][:2] != new["state_code"]:
        raise ApiError("Company GSTIN does not match the selected state", field="gstin")
    for k in ("estimate_prefix", "invoice_prefix", "receipt_prefix"):
        v = new[k].upper()
        if not v or len(v) > 6 or not v.replace("-", "").isalnum():
            raise ApiError("Prefix: 1–6 letters/numbers", field=k)
        new[k] = v
    if not new["customer_prefix"] or len(new["customer_prefix"]) > 8:
        raise ApiError("Customer ID prefix: 1–8 characters", field="customer_prefix")
    for k, lo, hi in (("estimate_validity_days", 1, 365), ("invoice_due_days", 0, 365)):
        try:
            n = int(new[k])
        except (TypeError, ValueError):
            raise ApiError("Enter a number of days", field=k)
        if not lo <= n <= hi:
            raise ApiError(f"Days must be between {lo} and {hi}", field=k)
        new[k] = str(n)
    new["round_off"] = "1" if to_bool(new["round_off"]) else "0"
    gst = float(D(new["default_gst_rate"], field="default_gst_rate"))
    if gst not in GST_RATES:
        raise ApiError("Default GST rate not allowed", field="default_gst_rate")
    new["default_gst_rate"] = f"{gst:g}"
    if new["theme"] not in THEMES:
        raise ApiError("Choose one of the colour themes", field="theme")
    changes = diff(before, new, list(DEFAULTS.keys()))
    with tx(conn):
        save_settings(conn, new, cid)
        if changes:
            audit("settings_update", "settings", cid, f"Updated company settings: {new['company_name']}", changes,
                  conn=conn)
    return jsonify(settings=get_settings(conn, cid), company_id=cid, is_active=cid == active_company_id(conn))


@bp.post("/logo")
def upload_logo():
    conn = get_db()
    cid = _company_arg(conn)
    f = request.files.get("logo")
    if not f:
        raise ApiError("Choose an image file")
    raw = f.read(LOGO_MAX + 1)
    if len(raw) > LOGO_MAX:
        raise ApiError("Logo must be under 2 MB")
    mime = logo_mime(raw)
    if not mime:
        raise ApiError("Logo must be a PNG or JPG image")
    with tx(conn):
        set_logo(conn, cid, raw, mime)
        audit("settings_update", "settings", cid, f"Uploaded new logo: {get_settings(conn, cid)['company_name']}",
              conn=conn)
    return jsonify(ok=True, company_id=cid)


@bp.delete("/logo")
def reset_logo():
    conn = get_db()
    cid = _company_arg(conn)
    with tx(conn):
        set_logo(conn, cid, None)
        audit("settings_update", "settings", cid, f"Reset logo to default: {get_settings(conn, cid)['company_name']}",
              conn=conn)
    return jsonify(ok=True, company_id=cid)


# ------------------------------------------------------------------ audit / trash
@bp.get("/audit")
def audit_list():
    conn = get_db()
    a = request.args
    c, p = ["1=1"], []
    if a.get("action"):
        c.append("action LIKE ?")
        p.append(a["action"] + "%")
    if a.get("user_id"):
        c.append("user_id = ?")
        p.append(int(a["user_id"]))
    if a.get("from"):
        c.append("substr(created_at,1,10) >= ?")
        p.append(a["from"][:10])
    if a.get("to"):
        c.append("substr(created_at,1,10) <= ?")
        p.append(a["to"][:10])
    if a.get("q"):
        c.append("(summary LIKE ? OR username LIKE ?)")
        p += [f"%{a['q']}%", f"%{a['q']}%"]
    page = max(1, int(a.get("page", 1) or 1))
    size = min(200, max(10, int(a.get("size", 50) or 50)))
    w = " AND ".join(c)
    total = scalar(conn, f"SELECT COUNT(*) FROM audit_log WHERE {w}", p)
    data = rows(conn, f"SELECT * FROM audit_log WHERE {w} ORDER BY id DESC LIMIT ? OFFSET ?",
                p + [size, (page - 1) * size])
    for d in data:
        d["details"] = json.loads(d["details"]) if d["details"] else None
    actions = [r["action"] for r in rows(conn, "SELECT DISTINCT action FROM audit_log ORDER BY action")]
    return jsonify(items=data, total=total, page=page, size=size, actions=actions)


@bp.get("/trash")
def trash():
    conn = get_db()
    return jsonify(
        customers=rows(conn, """SELECT c.id, c.code, c.name, c.phone, c.deleted_at, u.full_name AS deleted_by_name
                                FROM customers c LEFT JOIN users u ON u.id = c.deleted_by WHERE c.is_deleted = 1
                                ORDER BY c.deleted_at DESC"""),
        estimates=rows(conn, """SELECT e.id, e.number, e.bill_name, e.grand_total, e.deleted_at,
                                u.full_name AS deleted_by_name FROM estimates e LEFT JOIN users u ON u.id = e.deleted_by
                                WHERE e.is_deleted = 1 ORDER BY e.deleted_at DESC"""))


# ------------------------------------------------------------------ backup / export
@bp.get("/backup")
def backup():
    """Consistent online backup of the whole database (SQLite backup API)."""
    src = get_db()
    if is_pg(src):
        raise ApiError("This shop's data is in the online database (Neon). Its backups are kept there "
                       "(Neon console → Backup & Restore). Use the Excel/CSV exports below for a copy.", status=400)
    fd, path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    dst = sqlite3.connect(path)
    with dst:
        src.backup(dst)
    dst.close()
    with tx(src):
        audit("backup_download", "system", None, "Downloaded database backup", conn=src)
    from .util import now
    fname = f"shankar_timber_backup_{now().strftime('%Y%m%d_%H%M')}.db"
    resp = send_file(path, as_attachment=True, download_name=fname, mimetype="application/octet-stream")
    resp.call_on_close(lambda: os.path.exists(path) and os.remove(path))
    return resp


EXPORTS = {
    "customers": "SELECT code, name, phone, whatsapp, email, address, delivery_address, city, state, pincode, gstin,"
                 " req_product_type, req_product, req_size, req_colour, req_items AS all_products, created_at, CASE WHEN is_deleted = 1 THEN 'deleted' ELSE 'active' END AS status FROM customers ORDER BY id",
    "products": "SELECT c.name AS category, p.name, p.model_no, p.subcategory, p.unit, p.pricing_basis, p.price_mode, p.price,"
                " p.min_price, p.max_price, p.hsn, p.gst_rate, p.is_active FROM products p JOIN categories c"
                " ON c.id = p.category_id ORDER BY c.sort_order, p.sort_order",
    "estimates": "SELECT (SELECT name FROM companies WHERE id = estimates.company_id) AS company, number, estimate_date, bill_name, bill_phone, bill_gstin, place_state, subtotal,"
                 " discount_amount, taxable_amount, cgst, sgst, igst, round_off, grand_total, status FROM estimates"
                 " WHERE is_deleted = 0 ORDER BY id",
    "invoices": "SELECT (SELECT name FROM companies WHERE id = invoices.company_id) AS company, number, invoice_date, invoice_time, bill_name, bill_phone, bill_gstin, place_state,"
                " supply_type, taxable_amount, cgst, sgst, igst, round_off, grand_total, amount_paid, balance, status,"
                " due_date FROM invoices ORDER BY id",
    "invoice_items": "SELECT i.number AS invoice, i.invoice_date, d.line_no, d.name, d.variant_name, d.hsn, d.qty,"
                     " d.unit, d.measure, d.pricing_basis, d.rate, d.gross, d.discount, d.taxable, d.gst_rate, d.cgst,"
                     " d.sgst, d.igst, d.total FROM doc_items d JOIN invoices i ON d.doc_type = 'invoice'"
                     " AND d.doc_id = i.id ORDER BY i.id, d.line_no",
    "payments": "SELECT (SELECT name FROM companies WHERE id = p.company_id) AS company, p.receipt_no, p.paid_at, c.name AS customer, i.number AS invoice, e.number AS estimate,"
                " p.method, p.reference, p.amount, CASE WHEN p.is_void = 1 THEN 'void' ELSE 'valid' END AS status"
                " FROM payments p JOIN customers c ON c.id = p.customer_id LEFT JOIN invoices i ON i.id = p.invoice_id"
                " LEFT JOIN estimates e ON e.id = p.estimate_id ORDER BY p.id",
    "audit": "SELECT created_at, username, action, entity, entity_id, summary, details, ip FROM audit_log ORDER BY id",
}


@bp.get("/export/<name>")
def export(name):
    if name not in EXPORTS:
        raise ApiError("Unknown export", status=404)
    conn = get_db()
    cur = conn.execute(EXPORTS[name])
    buf = io.StringIO()
    buf.write("﻿")
    w = csv.writer(buf)
    w.writerow([d[0] for d in cur.description])
    w.writerows(cur.fetchall())
    with tx(conn):
        audit("export", "system", None, f"Exported {name} CSV", conn=conn)
    from .util import today_str
    return Response(buf.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{name}_{today_str()}.csv"'})
