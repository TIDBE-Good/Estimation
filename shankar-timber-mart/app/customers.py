"""Customer management."""
import json
import re

from flask import Blueprint, g, jsonify, request

from .auth import admin_required, audit, diff, has_perm, require_perm
from .db import get_db, row, rows, scalar, tx
from .numbering import next_number
from .settings_store import get_settings
from .util import (ApiError, clean_text, normalize_email, normalize_gstin, normalize_phone, now_str,
                   resolve_state)

bp = Blueprint("customers", __name__, url_prefix="/api/customers")

FIELDS = ["name", "phone", "whatsapp", "email", "address", "delivery_address", "city", "state", "state_code",
          "pincode", "gstin", "notes", "req_product_type", "req_product", "req_size", "req_colour", "req_items"]

# What the customer is looking for (asked at the end of "New customer by voice"; all optional)
REQUIREMENT_FIELDS = {"req_product_type": ("Product type", 80), "req_product": ("Product name", 120),
                      "req_size": ("Size", 60), "req_colour": ("Colour", 60)}
MAX_REQ_ITEMS = 30


def clean_requirements(data, existing=None):
    """Every product the customer asked for, as a list of {req_product_type, req_product, req_size, req_colour}.
    Takes req_items (a list, or its JSON text); older clients that send only the single req_* fields still work."""
    # the single fields are always checked (e.g. too long), even when the list is what gets saved
    single = ({k: clean_text(data.get(k), k, max_len=ml, label=lb) for k, (lb, ml) in REQUIREMENT_FIELDS.items()}
              if any(k in data for k in REQUIREMENT_FIELDS) else None)
    raw = data.get("req_items")
    if isinstance(raw, str) and raw.strip():
        try:
            raw = json.loads(raw)
        except ValueError:
            raise ApiError("The products asked for are not valid", field="req_items")
    if raw in (None, "", []):
        raw = [data] if (data.get("req_product") or data.get("req_product_type")) else []
    if not isinstance(raw, list):
        raise ApiError("The products asked for are not valid", field="req_items")
    if len(raw) > MAX_REQ_ITEMS:
        raise ApiError(f"Too many products (max {MAX_REQ_ITEMS})", field="req_items")
    items = []
    for it in raw:
        if not isinstance(it, dict):
            raise ApiError("The products asked for are not valid", field="req_items")
        one = {k: clean_text(it.get(k), k, max_len=max_len, label=label) for k, (label, max_len) in REQUIREMENT_FIELDS.items()}
        if one["req_product"] or one["req_product_type"]:
            items.append(one)
    # a client that edits only the single req_* fields (and echoes the list back unchanged) changes the first product
    # Only when the list sent back is exactly the one already saved (an older client that edits just the single
    # fields and echoes the rest) do the single fields change the first product; a new list always wins.
    stored = None
    if existing is not None:
        try:
            stored = json.loads(existing["req_items"] or "[]")
        except (ValueError, TypeError, KeyError, IndexError):
            stored = None
    if items and single is not None and data.get("req_items") not in (None, "", []) and stored is not None and items == stored:
        if single != items[0]:
            if single["req_product"] or single["req_product_type"]:
                items[0] = single
            else:
                items.pop(0)
    return items


def scope_sql(alias="c"):
    """SQL fragment restricting which customers the current user may see."""
    if has_perm("perm_view_all_customers"):
        return "1=1", []
    uid = g.user["id"]
    return (f"({alias}.created_by = ? OR EXISTS (SELECT 1 FROM estimates e2 WHERE e2.customer_id = {alias}.id"
            f" AND e2.created_by = ?) OR EXISTS (SELECT 1 FROM invoices i2 WHERE i2.customer_id = {alias}.id"
            f" AND i2.created_by = ?))"), [uid, uid, uid]


def get_visible_customer(conn, cid, include_deleted=False):
    where, params = scope_sql("c")
    c = row(conn, f"SELECT c.* FROM customers c WHERE c.id = ? AND {where}", [cid] + params)
    if not c or (c["is_deleted"] and not (include_deleted and g.user["role"] == "admin")):
        raise ApiError("Customer not found", status=404)
    return c


def validate_customer(data, existing=None):
    out = {}
    out["name"] = clean_text(data.get("name"), "name", required=True, max_len=120, label="Customer name")
    if len(out["name"]) < 2:
        raise ApiError("Customer name is too short", field="name")
    out["phone"] = normalize_phone(data.get("phone"), "phone")
    out["whatsapp"] = normalize_phone(data.get("whatsapp"), "whatsapp", required=False)
    out["email"] = normalize_email(data.get("email"))
    out["address"] = clean_text(data.get("address"), "address", max_len=400)
    out["delivery_address"] = clean_text(data.get("delivery_address"), "delivery_address", max_len=400)
    out["city"] = clean_text(data.get("city"), "city", max_len=60)
    pin = clean_text(data.get("pincode"), "pincode", max_len=6)
    if pin and not (pin.isdigit() and len(pin) == 6):
        raise ApiError("Pincode must be 6 digits", field="pincode")
    out["pincode"] = pin
    out["gstin"] = normalize_gstin(data.get("gstin"))
    if out["gstin"]:
        # place of supply follows the GSTIN's state code
        out["state"], out["state_code"] = resolve_state(state_code=out["gstin"][:2])
    else:
        out["state"], out["state_code"] = resolve_state(data.get("state") or "Tamil Nadu", data.get("state_code"))
    out["notes"] = clean_text(data.get("notes"), "notes", max_len=500)
    items = clean_requirements(data, existing)
    first = items[0] if items else {}
    for key in REQUIREMENT_FIELDS:
        out[key] = first.get(key, "")  # the single fields always mirror the first product
    out["req_items"] = json.dumps(items, ensure_ascii=False) if items else ""
    return out


def check_duplicates(conn, data, exclude_id=None):
    params = [data["phone"]]
    sql = "SELECT id, code, name FROM customers WHERE phone = ? AND is_deleted = 0"
    if exclude_id:
        sql += " AND id <> ?"
        params.append(exclude_id)
    dup = row(conn, sql, params)
    if dup:
        raise ApiError(f"This phone number already belongs to {dup['name']} ({dup['code']})", status=409,
                       field="phone", code="duplicate_customer")
    if data["gstin"]:
        params = [data["gstin"]]
        sql = "SELECT id, code, name FROM customers WHERE gstin = ? AND is_deleted = 0"
        if exclude_id:
            sql += " AND id <> ?"
            params.append(exclude_id)
        dup = row(conn, sql, params)
        if dup:
            raise ApiError(f"This GSTIN already belongs to {dup['name']} ({dup['code']})", status=409,
                           field="gstin", code="duplicate_customer")


def search_customers_by_words(conn, words, limit=10):
    """Customers (visible to this user) whose name contains any spoken word. Tolerates small speech-recognition
    spelling differences ("jems" -> James). Returns (customers best first, words that matched)."""
    from .assistant import lev
    words = [w.lower() for w in words if w and len(w) >= 3]
    if not words:
        return [], set()
    where, params = scope_sql("c")
    cands = rows(conn, f"SELECT c.id, c.code, c.name, c.phone, c.city FROM customers c "
                       f"WHERE c.is_deleted = 0 AND {where} ORDER BY c.id DESC LIMIT 20000", params)
    def sound(x):  # consonant skeleton: james / jems / jamez -> jms
        x = x.replace("ph", "f").replace("th", "t").replace("sh", "s").replace("z", "s")
        x = re.sub(r"(.)\1+", r"\1", x)
        return x[:1] + re.sub(r"[aeiouyh]", "", x[1:])

    scored, used = [], set()
    for c in cands:
        name_toks = re.findall(r"[a-z\u0b80-\u0bff]+", c["name"].lower())
        score, hit = 0.0, set()
        for w in words:
            best = 0.0
            for t in name_toks:
                if t == w:
                    best = 3
                elif t.startswith(w):
                    best = max(best, 2)
                elif len(w) >= 4 and len(t) >= 4 and lev(w, t, 1) <= 1:
                    best = max(best, 1.5)
                elif len(w) >= 4 and len(t) >= 4 and sound(w) == sound(t):
                    best = max(best, 1.25)
                elif len(w) >= 6 and len(t) >= 6 and lev(w, t, 2) <= 2:
                    best = max(best, 1)
            if best:
                score += best
                hit.add(w)
        if score:
            scored.append((score, c, hit))
    if not scored:
        return [], set()
    top = max(s for s, _, _ in scored)
    keep = [(s, c, h) for s, c, h in scored if s >= top / 2]
    keep.sort(key=lambda x: (-x[0], x[1]["name"].lower(), x[1]["id"]))
    for _, _, h in keep[:limit]:
        used |= h
    return [c for _, c, _ in keep[:limit]], used


def resolve_spoken_customer(conn, cust, words=()):
    """Matches what the assistant heard against existing customers the user may see.
    Returns {"match": customer|None, "matches": [possible customers], "id_not_found": str|None,
    "prefer_new": bool, "matched_words": set}."""
    out = {"match": None, "matches": [], "id_not_found": None, "prefer_new": False, "matched_words": set()}
    where, params = scope_sql("c")
    cols = "c.id, c.code, c.name, c.phone, c.city"
    base = f"FROM customers c WHERE c.is_deleted = 0 AND {where}"
    n = cust.get("code_number")
    if n:
        # codes are prefix + zero-padded number; compare the trailing number so old prefixes still work
        cands = [c for c in rows(conn, f"SELECT {cols} {base} AND c.code LIKE ?", params + [f"%{n:05d}"])
                 if int(re.search(r"(\d+)$", c["code"]).group(1)) == n]
        if len(cands) == 1:
            out["match"] = cands[0]
        elif cands:
            out["matches"] = cands
        else:
            out["id_not_found"] = f"{get_settings(conn)['customer_prefix']}{n:05d}"
        return out
    if cust.get("phone"):
        out["match"] = row(conn, f"SELECT {cols} {base} AND c.phone = ?", params + [cust["phone"]])
        if out["match"]:
            return out
        out["prefer_new"] = True  # a phone nobody has yet -> most likely a new customer
    words = list(words)
    for w in re.findall(r"[a-z\u0b80-\u0bff]+", (cust.get("name") or "").lower()):
        if w not in words:
            words.insert(0, w)
    out["matches"], out["matched_words"] = search_customers_by_words(conn, words)
    return out


def customer_summary(conn, cid):
    inv = row(conn, """SELECT COUNT(*) AS invoices, COALESCE(SUM(grand_total),0) AS billed,
                       COALESCE(SUM(amount_paid),0) AS paid, COALESCE(SUM(balance),0) AS balance,
                       MAX(invoice_date) AS last_purchase
                       FROM invoices WHERE customer_id = ? AND status <> 'cancelled'""", (cid,))
    est = scalar(conn, "SELECT COUNT(*) FROM estimates WHERE customer_id = ? AND is_deleted = 0", (cid,))
    adv = scalar(conn, """SELECT COALESCE(SUM(amount),0) FROM payments
                          WHERE customer_id = ? AND is_void = 0 AND invoice_id IS NULL""", (cid,))
    inv["estimates"] = est
    inv["advance_unbilled"] = round(adv, 2)
    for k in ("billed", "paid", "balance"):
        inv[k] = round(inv[k], 2)
    return inv


@bp.get("")
def list_customers():
    conn = get_db()
    q = (request.args.get("q") or "").strip()
    page = max(1, int(request.args.get("page", 1) or 1))
    size = min(100, max(5, int(request.args.get("size", 30) or 30)))
    where, params = scope_sql("c")
    clauses = ["c.is_deleted = 0", where]
    if q:
        digits = "".join(ch for ch in q if ch.isdigit())
        like = f"%{q}%"
        sub = ["c.name LIKE ?", "c.code LIKE ?", "c.gstin LIKE ?", "c.city LIKE ?"]
        p = [like, like, like.upper(), like]
        if len(digits) >= 3:
            sub += ["c.phone LIKE ?", "c.whatsapp LIKE ?"]
            p += [f"%{digits}%", f"%{digits}%"]
        clauses.append("(" + " OR ".join(sub) + ")")
        params += p
    sql_where = " AND ".join(clauses)
    total = scalar(conn, f"SELECT COUNT(*) FROM customers c WHERE {sql_where}", params)
    data = rows(conn, f"""SELECT c.id, c.code, c.name, c.phone, c.whatsapp, c.city, c.state, c.gstin, c.created_at,
                          u.full_name AS created_by_name,
                          (SELECT COALESCE(SUM(balance),0) FROM invoices i WHERE i.customer_id = c.id
                             AND i.status <> 'cancelled') AS balance,
                          (SELECT COALESCE(SUM(grand_total),0) FROM invoices i WHERE i.customer_id = c.id
                             AND i.status <> 'cancelled') AS billed
                          FROM customers c LEFT JOIN users u ON u.id = c.created_by
                          WHERE {sql_where} ORDER BY c.id DESC LIMIT ? OFFSET ?""",
                params + [size, (page - 1) * size])
    return jsonify(items=data, total=total, page=page, size=size)


@bp.get("/lookup")
def lookup():
    """Exact phone lookup (works even outside the employee's scope, returns minimal data)
    so staff can pick an existing customer instead of creating a duplicate."""
    phone = normalize_phone(request.args.get("phone"), "phone")
    c = row(get_db(), "SELECT id, code, name, city FROM customers WHERE phone = ? AND is_deleted = 0", (phone,))
    return jsonify(customer=c)


@bp.post("")
def create_customer():
    data = validate_customer(request.get_json(silent=True) or {})
    conn = get_db()
    with tx(conn):
        check_duplicates(conn, data)
        code = next_number(conn, "customer")
        ts = now_str()
        cid = conn.execute(
            f"INSERT INTO customers(code, {', '.join(FIELDS)}, created_by, created_at) VALUES "
            f"(?, {', '.join('?' for _ in FIELDS)}, ?, ?)",
            [code] + [data[f] for f in FIELDS] + [g.user["id"], ts]).lastrowid
        audit("customer_create", "customer", cid, f"Created customer {code} {data['name']}", conn=conn)
    # same name is allowed (different people) — each still gets its own customer ID
    same = scalar(conn, "SELECT COUNT(*) FROM customers WHERE name = ? COLLATE NOCASE AND id <> ? AND is_deleted = 0",
                  (data["name"], cid))
    return jsonify(customer=row(conn, "SELECT * FROM customers WHERE id = ?", (cid,)), same_name_count=same), 201


@bp.get("/<int:cid>")
def get_customer(cid):
    conn = get_db()
    c = get_visible_customer(conn, cid, include_deleted=True)
    c["summary"] = customer_summary(conn, cid)
    c["created_by_name"] = scalar(conn, "SELECT full_name FROM users WHERE id = ?", (c["created_by"],))
    doc_scope = "" if has_perm("perm_view_all_customers") else " AND created_by = ?"
    dp = [] if not doc_scope else [g.user["id"]]
    c["estimates"] = rows(conn, f"""SELECT id, number, status, estimate_date, grand_total, invoice_id
                                    FROM estimates WHERE customer_id = ? AND is_deleted = 0 {doc_scope}
                                    ORDER BY id DESC LIMIT 200""", [cid] + dp)
    c["invoices"] = rows(conn, f"""SELECT id, number, status, invoice_date, invoice_time, grand_total, amount_paid,
                                   balance, total_tax FROM invoices WHERE customer_id = ? {doc_scope}
                                   ORDER BY id DESC LIMIT 200""", [cid] + dp)
    c["payments"] = rows(conn, f"""SELECT p.id, p.receipt_no, p.amount, p.method, p.reference, p.paid_at, p.is_void,
                                   i.number AS invoice_number, e.number AS estimate_number
                                   FROM payments p LEFT JOIN invoices i ON i.id = p.invoice_id
                                   LEFT JOIN estimates e ON e.id = p.estimate_id
                                   WHERE p.customer_id = ? {doc_scope.replace('created_by', 'p.created_by')}
                                   ORDER BY p.id DESC LIMIT 200""", [cid] + dp)
    c["products"] = rows(conn, f"""SELECT it.name, it.variant_name, it.specs_json, it.qty, it.unit, it.measure,
                                   it.pricing_basis, it.length, it.width, it.thickness, it.rate, it.taxable,
                                   it.gst_rate, it.total, i.number AS invoice_number, i.invoice_date, i.invoice_time,
                                   i.id AS invoice_id
                                   FROM doc_items it JOIN invoices i ON it.doc_type = 'invoice' AND it.doc_id = i.id
                                   WHERE i.customer_id = ? AND i.status <> 'cancelled'
                                   {doc_scope.replace('created_by', 'i.created_by')}
                                   ORDER BY i.id DESC, it.line_no LIMIT 500""", [cid] + dp)
    c["can_edit"] = has_perm("perm_edit_customers")
    c["can_delete"] = g.user["role"] == "admin"
    return jsonify(customer=c)


@bp.put("/<int:cid>")
def update_customer(cid):
    require_perm("perm_edit_customers", "You do not have permission to edit customers")
    conn = get_db()
    before = get_visible_customer(conn, cid)
    data = validate_customer(request.get_json(silent=True) or {}, before)
    with tx(conn):
        check_duplicates(conn, data, exclude_id=cid)
        changes = diff(before, data, FIELDS)
        if changes:
            conn.execute(f"UPDATE customers SET {', '.join(f + ' = ?' for f in FIELDS)}, updated_by = ?, "
                         f"updated_at = ? WHERE id = ?",
                         [data[f] for f in FIELDS] + [g.user["id"], now_str(), cid])
            audit("customer_update", "customer", cid, f"Edited customer {before['code']}", changes, conn=conn)
    return jsonify(customer=row(conn, "SELECT * FROM customers WHERE id = ?", (cid,)))


@bp.delete("/<int:cid>")
@admin_required
def delete_customer(cid):
    conn = get_db()
    c = row(conn, "SELECT * FROM customers WHERE id = ? AND is_deleted = 0", (cid,))
    if not c:
        raise ApiError("Customer not found", status=404)
    with tx(conn):
        conn.execute("UPDATE customers SET is_deleted = 1, deleted_by = ?, deleted_at = ? WHERE id = ?",
                     (g.user["id"], now_str(), cid))
        audit("customer_delete", "customer", cid, f"Deleted customer {c['code']} {c['name']} (soft delete)",
              conn=conn)
    return jsonify(ok=True)


@bp.post("/<int:cid>/restore")
@admin_required
def restore_customer(cid):
    conn = get_db()
    c = row(conn, "SELECT * FROM customers WHERE id = ? AND is_deleted = 1", (cid,))
    if not c:
        raise ApiError("Customer not found in recycle bin", status=404)
    with tx(conn):
        if row(conn, "SELECT id FROM customers WHERE phone = ? AND is_deleted = 0", (c["phone"],)):
            raise ApiError("Another active customer now uses this phone number", status=409)
        if c["gstin"] and row(conn, "SELECT id FROM customers WHERE gstin = ? AND is_deleted = 0", (c["gstin"],)):
            raise ApiError("Another active customer now uses this GSTIN", status=409)
        conn.execute("UPDATE customers SET is_deleted = 0, deleted_by = NULL, deleted_at = NULL WHERE id = ?",
                     (cid,))
        audit("customer_restore", "customer", cid, f"Restored customer {c['code']}", conn=conn)
    return jsonify(ok=True)
