"""Estimates, invoices and payments."""
import json
from datetime import datetime, timedelta
from decimal import Decimal

from flask import Blueprint, g, jsonify, request

from .auth import admin_required, audit, has_perm, require_perm
from .calc import (build_line, check_discount_permission, compute, lines_from_db, serialize_line,
                   serialize_totals, tax_summary)
from .customers import get_visible_customer
from .db import get_db, row, rows, scalar, tx
from .numbering import next_number
from .settings_store import get_settings
from .util import (ApiError, D, clean_text, f2, now_str, parse_date, parse_time, r2, resolve_state, to_bool,
                   today_str)

bp = Blueprint("documents", __name__, url_prefix="/api")

PAYMENT_METHODS = ["Cash", "UPI", "Card", "Bank Transfer", "Cheque", "Credit"]
TOTAL_COLS = ["subtotal", "discount_type", "discount_value", "discount_amount", "taxable_amount", "cgst", "sgst",
              "igst", "total_tax", "round_off", "grand_total"]
ITEM_COLS = ["line_no", "kind", "product_id", "variant_id", "category", "name", "variant_name", "specs_json",
             "notes", "pricing_basis", "unit", "length", "width", "thickness", "qty", "measure", "rate", "gross",
             "discount", "taxable", "gst_rate", "hsn", "cgst", "sgst", "igst", "total"]


# ------------------------------------------------------------------ helpers
def doc_scope(alias):
    if has_perm("perm_view_all_customers"):
        return "1=1", []
    return f"{alias}.created_by = ?", [g.user["id"]]


def _money(v):
    return f2(v) if isinstance(v, Decimal) else v


def build_document(conn, data, user, customer_optional=False, company_id=None):
    """Validate + price + tax a draft. Returns dict with customer, lines (Decimal), totals.
    customer_optional: only for price previews of a customer who is not saved yet (place of supply then comes
    from place_state / place_state_code, or the shop's own state)."""
    customer = None
    if not (customer_optional and data.get("customer_id") in (None, "")):
        try:
            cid = int(data.get("customer_id"))
        except (TypeError, ValueError):
            raise ApiError("Please choose a customer", field="customer_id")
        customer = get_visible_customer(conn, cid)
    items = data.get("items") or []
    if not isinstance(items, list) or not items:
        raise ApiError("Please add at least one item", field="items")
    if len(items) > 200:
        raise ApiError("Too many items in one document (max 200)", field="items")
    lines = [build_line(conn, it, user, i + 1) for i, it in enumerate(items)]
    settings = get_settings(conn, company_id)  # the issuing company decides CGST+SGST vs IGST and rounding
    fallback_code = customer["state_code"] if customer else (None if data.get("place_state") else settings["state_code"])
    place_name, place_code = resolve_state(data.get("place_state"), data.get("place_state_code") or fallback_code)
    supply = "intra" if place_code == settings["state_code"] else "inter"
    lines, totals = compute(lines, data.get("discount_type") or "none", data.get("discount_value") or 0, supply,
                            round_off=settings["round_off"] == "1")
    check_discount_permission(user, totals)
    if totals["grand_total"] <= 0:
        raise ApiError("Total must be more than zero")
    return {"customer": customer, "lines": lines, "totals": totals, "place_state": place_name,
            "place_state_code": place_code, "supply_type": supply}


def insert_items(conn, doc_type, doc_id, lines):
    conn.execute("DELETE FROM doc_items WHERE doc_type = ? AND doc_id = ?", (doc_type, doc_id))
    for ln in lines:
        vals = []
        for c in ITEM_COLS:
            if c == "specs_json":
                v = json.dumps(ln.get("specs") or {}, ensure_ascii=False) if "specs" in ln else ln.get("specs_json",
                                                                                                        "{}")
            else:
                v = _money(ln.get(c))
            vals.append(v)
        conn.execute(f"INSERT INTO doc_items(doc_type, doc_id, {', '.join(ITEM_COLS)}) VALUES "
                     f"(?, ?, {', '.join('?' for _ in ITEM_COLS)})", [doc_type, doc_id] + vals)


def get_items(conn, doc_type, doc_id):
    return lines_from_db(rows(conn, "SELECT * FROM doc_items WHERE doc_type = ? AND doc_id = ? ORDER BY line_no",
                              (doc_type, doc_id)))


def estimate_payments(conn, eid):
    return rows(conn, """SELECT p.*, u.full_name AS created_by_name FROM payments p
                         LEFT JOIN users u ON u.id = p.created_by WHERE p.estimate_id = ? ORDER BY p.id""", (eid,))


def advance_total(conn, eid):
    return round(scalar(conn, "SELECT COALESCE(SUM(amount),0) FROM payments WHERE estimate_id = ? AND is_void = 0",
                        (eid,)), 2)


def load_estimate(conn, eid, include_deleted=False):
    where, params = doc_scope("e")
    e = row(conn, f"""SELECT e.*, u.full_name AS created_by_name, c.code AS customer_code, c.email AS customer_email,
                      c.whatsapp AS customer_whatsapp, i.number AS invoice_number,
                      (SELECT name FROM companies WHERE id = e.company_id) AS company_name
                      FROM estimates e JOIN customers c ON c.id = e.customer_id
                      LEFT JOIN users u ON u.id = e.created_by LEFT JOIN invoices i ON i.id = e.invoice_id
                      WHERE e.id = ? AND {where}""", [eid] + params)
    if not e or (e["is_deleted"] and not (include_deleted and g.user["role"] == "admin")):
        raise ApiError("Estimate not found", status=404)
    return e


def load_invoice(conn, iid):
    where, params = doc_scope("i")
    inv = row(conn, f"""SELECT i.*, u.full_name AS created_by_name, c.code AS customer_code, c.email AS customer_email,
                        c.whatsapp AS customer_whatsapp, e.number AS estimate_number,
                        (SELECT name FROM companies WHERE id = i.company_id) AS company_name
                        FROM invoices i JOIN customers c ON c.id = i.customer_id
                        LEFT JOIN users u ON u.id = i.created_by LEFT JOIN estimates e ON e.id = i.estimate_id
                        WHERE i.id = ? AND {where}""", [iid] + params)
    if not inv:
        raise ApiError("Invoice not found", status=404)
    return inv


def issuer_id(conn, doc):
    """The company that issued a document; documents from before company profiles belong to the active one."""
    cid = doc.get("company_id")
    if cid and scalar(conn, "SELECT 1 FROM companies WHERE id = ?", (cid,)):
        return cid
    return get_settings(conn)["company_id"]


def recompute_invoice(conn, iid):
    inv = row(conn, "SELECT * FROM invoices WHERE id = ?", (iid,))
    paid = Decimal(str(scalar(conn, "SELECT COALESCE(SUM(amount),0) FROM payments WHERE invoice_id = ? AND is_void = 0",
                              (iid,))))
    paid = r2(paid)
    grand = r2(Decimal(str(inv["grand_total"])))
    balance = grand - paid
    if inv["status"] == "cancelled":
        status = "cancelled"
    elif balance <= 0:
        status = "paid"
    elif paid > 0:
        status = "partial"
    else:
        status = "unpaid"
    conn.execute("UPDATE invoices SET amount_paid = ?, balance = ?, status = ? WHERE id = ?",
                 (f2(paid), f2(balance), status, iid))


def _client_token(data):
    tok = data.get("client_token")
    if tok is None:
        return None
    tok = str(tok)[:64]
    return tok or None


def _validate_payment_input(data, max_amount, field_prefix=""):
    amount = r2(D(data.get("amount"), field="amount"))
    if amount <= 0:
        raise ApiError("Amount must be more than zero", field="amount")
    if amount > max_amount:
        raise ApiError(f"Amount cannot be more than the balance ₹{max_amount:.2f}", field="amount")
    method = data.get("method") or "Cash"
    if method not in PAYMENT_METHODS or method == "Credit":
        raise ApiError("Choose a payment method", field="method")
    reference = clean_text(data.get("reference"), "reference", max_len=80)
    if method in ("Cheque", "Bank Transfer") and not reference:
        raise ApiError("Enter the cheque / transaction number", field="reference")
    notes = clean_text(data.get("notes"), "notes", max_len=200)
    paid_date = parse_date(data.get("paid_date") or today_str(), "paid_date")
    if paid_date > today_str():
        raise ApiError("Payment date cannot be in the future", field="paid_date")
    paid_time = parse_time(data.get("paid_time"), "paid_time")
    return amount, method, reference, notes, f"{paid_date} {paid_time}"


def estimate_response(conn, e):
    e = dict(e)
    e["items"] = get_items(conn, "estimate", e["id"])
    e["tax_summary"] = tax_summary(e["items"], e["supply_type"])
    e["payments"] = estimate_payments(conn, e["id"])
    e["advance_paid"] = advance_total(conn, e["id"])
    e["balance"] = round(e["grand_total"] - e["advance_paid"], 2)
    e["payment_status"] = ("paid" if e["advance_paid"] >= e["grand_total"] and e["grand_total"] > 0
                           else "advance" if e["advance_paid"] > 0 else "none")
    is_owner = e["created_by"] == g.user["id"]
    is_admin = g.user["role"] == "admin"
    open_ = e["status"] == "open" and not e["is_deleted"]
    e["expired"] = bool(e["valid_until"] and e["valid_until"] < today_str())
    e["can_edit"] = open_ and (is_admin or is_owner)
    e["can_convert"] = open_ and has_perm("perm_create_invoice") and (is_admin or not e["expired"])
    e["can_cancel"] = open_ and (is_admin or is_owner)
    e["can_delete"] = is_admin and not e["is_deleted"] and e["status"] != "converted"
    e["can_receive_advance"] = open_ and has_perm("perm_record_payment") and e["balance"] > 0
    return e


def invoice_response(conn, inv):
    inv = dict(inv)
    inv["items"] = get_items(conn, "invoice", inv["id"])
    inv["tax_summary"] = tax_summary(inv["items"], inv["supply_type"])
    inv["payments"] = rows(conn, """SELECT p.*, u.full_name AS created_by_name FROM payments p
                                    LEFT JOIN users u ON u.id = p.created_by
                                    WHERE p.invoice_id = ? ORDER BY p.id""", (inv["id"],))
    is_admin = g.user["role"] == "admin"
    active = inv["status"] != "cancelled"
    inv["can_receive_payment"] = active and inv["balance"] > 0 and has_perm("perm_record_payment")
    inv["can_edit"] = active and (is_admin or inv["created_by"] == g.user["id"])
    inv["can_cancel"] = active and is_admin
    inv["can_void_payment"] = is_admin
    inv["overdue"] = bool(active and inv["balance"] > 0 and inv["due_date"] and inv["due_date"] < today_str())
    return inv


def _date_filters(args, col, clauses, params):
    if args.get("from"):
        clauses.append(f"{col} >= ?")
        params.append(parse_date(args.get("from"), "from"))
    if args.get("to"):
        clauses.append(f"{col} <= ?")
        params.append(parse_date(args.get("to"), "to"))


# ------------------------------------------------------------------ preview
@bp.post("/calc")
def calc_preview():
    """Live totals for the estimate editor. Same engine as save, nothing stored."""
    data = request.get_json(silent=True) or {}
    conn = get_db()
    doc = build_document(conn, data, g.user, customer_optional=True)
    return jsonify(items=[serialize_line(l) for l in doc["lines"]], totals=serialize_totals(doc["totals"]),
                   place_state=doc["place_state"], place_state_code=doc["place_state_code"],
                   supply_type=doc["supply_type"], tax_summary=tax_summary(doc["lines"], doc["supply_type"]))


# ------------------------------------------------------------------ estimates
@bp.get("/estimates")
def list_estimates():
    conn = get_db()
    a = request.args
    where, params = doc_scope("e")
    clauses = ["e.is_deleted = 0", where]
    if a.get("status") in ("open", "converted", "cancelled"):
        clauses.append("e.status = ?")
        params.append(a["status"])
    if a.get("customer_id"):
        clauses.append("e.customer_id = ?")
        params.append(int(a["customer_id"]))
    if a.get("employee_id") and g.user["role"] == "admin":
        clauses.append("e.created_by = ?")
        params.append(int(a["employee_id"]))
    _date_filters(a, "e.estimate_date", clauses, params)
    q = (a.get("q") or "").strip()
    if q:
        like = f"%{q}%"
        clauses.append("(e.number LIKE ? OR e.bill_name LIKE ? OR e.bill_phone LIKE ? OR c.code LIKE ?)")
        params += [like, like, like, like]
    page = max(1, int(a.get("page", 1) or 1))
    size = min(100, max(5, int(a.get("size", 30) or 30)))
    w = " AND ".join(clauses)
    total = scalar(conn, f"SELECT COUNT(*) FROM estimates e JOIN customers c ON c.id = e.customer_id WHERE {w}",
                   params)
    data = rows(conn, f"""SELECT e.id, e.number, e.status, e.estimate_date, e.estimate_time, e.valid_until,
                          e.bill_name, e.bill_phone, e.grand_total, e.invoice_id, c.code AS customer_code,
                          u.full_name AS created_by_name,
                          (SELECT COUNT(*) FROM doc_items d WHERE d.doc_type='estimate' AND d.doc_id=e.id) AS item_count,
                          (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.estimate_id=e.id AND p.is_void=0)
                            AS advance_paid
                          FROM estimates e JOIN customers c ON c.id = e.customer_id
                          LEFT JOIN users u ON u.id = e.created_by
                          WHERE {w} ORDER BY e.id DESC LIMIT ? OFFSET ?""", params + [size, (page - 1) * size])
    return jsonify(items=data, total=total, page=page, size=size)


def _estimate_header(conn, data, doc, settings, existing=None):
    est_date = parse_date(data.get("estimate_date") or (existing or {}).get("estimate_date") or today_str(),
                          "estimate_date")
    validity = int(settings["estimate_validity_days"] or 15)
    default_valid = (datetime.strptime(est_date, "%Y-%m-%d") + timedelta(days=validity)).strftime("%Y-%m-%d")
    valid_until = parse_date(data.get("valid_until") or default_valid, "valid_until")
    if valid_until < est_date:
        raise ApiError("Valid-until date cannot be before the estimate date", field="valid_until")
    c = doc["customer"]
    billing = clean_text(data.get("billing_address") if data.get("billing_address") is not None else c["address"],
                         "billing_address", max_len=400)
    delivery = clean_text(data.get("delivery_address") if data.get("delivery_address") is not None
                          else (c["delivery_address"] or c["address"]), "delivery_address", max_len=400)
    t = doc["totals"]
    return {
        "customer_id": c["id"], "estimate_date": est_date, "valid_until": valid_until,
        "supply_type": doc["supply_type"], "place_state": doc["place_state"],
        "place_state_code": doc["place_state_code"], "bill_name": c["name"], "bill_phone": c["phone"],
        "bill_gstin": c["gstin"] or "", "billing_address": billing, "delivery_address": delivery,
        "notes": clean_text(data.get("notes"), "notes", max_len=1000),
        **{k: _money(t[k]) for k in TOTAL_COLS},
    }


@bp.post("/estimates")
def create_estimate():
    data = request.get_json(silent=True) or {}
    conn = get_db()
    token = _client_token(data)
    if token:
        existing = row(conn, "SELECT id FROM estimates WHERE client_token = ?", (token,))
        if existing:  # double tap / retry: return the already-saved estimate
            return jsonify(estimate=estimate_response(conn, load_estimate(conn, existing["id"])), duplicate=True)
    doc = build_document(conn, data, g.user)
    settings = get_settings(conn)
    hdr = _estimate_header(conn, data, doc, settings)
    with tx(conn):
        company_id = settings["company_id"]  # issued under the active company
        number = next_number(conn, "estimate", hdr["estimate_date"], company_id)
        ts = now_str()
        cols = list(hdr.keys())
        eid = conn.execute(
            f"INSERT INTO estimates(number, status, estimate_time, client_token, created_by, created_at, company_id, "
            f"{', '.join(cols)}) VALUES (?, 'open', ?, ?, ?, ?, ?, {', '.join('?' for _ in cols)})",
            [number, parse_time(data.get("estimate_time")), token, g.user["id"], ts, company_id]
            + [hdr[c] for c in cols]
        ).lastrowid
        insert_items(conn, "estimate", eid, doc["lines"])
        audit("estimate_create", "estimate", eid,
              f"Created estimate {number} for {hdr['bill_name']} — ₹{hdr['grand_total']:.2f}", conn=conn)
    return jsonify(estimate=estimate_response(conn, load_estimate(conn, eid))), 201


@bp.get("/estimates/<int:eid>")
def get_estimate(eid):
    conn = get_db()
    return jsonify(estimate=estimate_response(conn, load_estimate(conn, eid, include_deleted=True)))


@bp.put("/estimates/<int:eid>")
def update_estimate(eid):
    data = request.get_json(silent=True) or {}
    conn = get_db()
    e = load_estimate(conn, eid)
    if e["status"] != "open":
        raise ApiError("Only open estimates can be edited", status=409)
    if g.user["role"] != "admin" and e["created_by"] != g.user["id"]:
        raise ApiError("You can only edit your own estimates", status=403)
    doc = build_document(conn, data, g.user, company_id=e.get("company_id"))
    hdr = _estimate_header(conn, data, doc, get_settings(conn, e.get("company_id")), existing=e)
    adv = advance_total(conn, eid)
    if adv > hdr["grand_total"] + 0.001:
        raise ApiError(f"Advance received (₹{adv:.2f}) is more than the new total", status=409)
    with tx(conn):
        cur = row(conn, "SELECT status FROM estimates WHERE id = ?", (eid,))
        if cur["status"] != "open":
            raise ApiError("Only open estimates can be edited", status=409)
        cols = list(hdr.keys())
        conn.execute(f"UPDATE estimates SET {', '.join(c + ' = ?' for c in cols)}, updated_by = ?, updated_at = ? "
                     f"WHERE id = ?", [hdr[c] for c in cols] + [g.user["id"], now_str(), eid])
        insert_items(conn, "estimate", eid, doc["lines"])
        audit("estimate_update", "estimate", eid, f"Edited estimate {e['number']}",
              {"grand_total": {"from": e["grand_total"], "to": hdr["grand_total"]}}, conn=conn)
    return jsonify(estimate=estimate_response(conn, load_estimate(conn, eid)))


@bp.post("/estimates/<int:eid>/cancel")
def cancel_estimate(eid):
    data = request.get_json(silent=True) or {}
    conn = get_db()
    e = load_estimate(conn, eid)
    if e["status"] != "open":
        raise ApiError("Only open estimates can be cancelled", status=409)
    if g.user["role"] != "admin" and e["created_by"] != g.user["id"]:
        raise ApiError("You can only cancel your own estimates", status=403)
    if advance_total(conn, eid) > 0:
        raise ApiError("This estimate has an advance payment. The admin must void the advance receipt first.",
                       status=409)
    reason = clean_text(data.get("reason"), "reason", max_len=200)
    with tx(conn):
        conn.execute("UPDATE estimates SET status = 'cancelled', cancelled_reason = ?, updated_by = ?, updated_at = ?"
                     " WHERE id = ?", (reason, g.user["id"], now_str(), eid))
        audit("estimate_cancel", "estimate", eid, f"Cancelled estimate {e['number']}", {"reason": reason}, conn=conn)
    return jsonify(estimate=estimate_response(conn, load_estimate(conn, eid)))


@bp.delete("/estimates/<int:eid>")
@admin_required
def delete_estimate(eid):
    conn = get_db()
    e = load_estimate(conn, eid)
    if e["status"] == "converted":
        raise ApiError("Converted estimates cannot be deleted (an invoice exists)", status=409)
    if advance_total(conn, eid) > 0:
        raise ApiError("Void the advance receipt first", status=409)
    with tx(conn):
        conn.execute("UPDATE estimates SET is_deleted = 1, deleted_by = ?, deleted_at = ? WHERE id = ?",
                     (g.user["id"], now_str(), eid))
        audit("estimate_delete", "estimate", eid, f"Deleted estimate {e['number']} (soft delete)", conn=conn)
    return jsonify(ok=True)


@bp.post("/estimates/<int:eid>/restore")
@admin_required
def restore_estimate(eid):
    conn = get_db()
    e = row(conn, "SELECT * FROM estimates WHERE id = ? AND is_deleted = 1", (eid,))
    if not e:
        raise ApiError("Estimate not found in recycle bin", status=404)
    with tx(conn):
        conn.execute("UPDATE estimates SET is_deleted = 0, deleted_by = NULL, deleted_at = NULL WHERE id = ?", (eid,))
        audit("estimate_restore", "estimate", eid, f"Restored estimate {e['number']}", conn=conn)
    return jsonify(ok=True)


@bp.post("/estimates/<int:eid>/payments")
def estimate_advance(eid):
    require_perm("perm_record_payment", "You do not have permission to receive payments")
    data = request.get_json(silent=True) or {}
    conn = get_db()
    e = load_estimate(conn, eid)
    token = _client_token(data)
    if token and row(conn, "SELECT id FROM payments WHERE client_token = ?", (token,)):
        return jsonify(estimate=estimate_response(conn, e), duplicate=True)
    if e["status"] != "open":
        raise ApiError("Advance can only be taken on open estimates", status=409)
    with tx(conn):
        bal = r2(Decimal(str(e["grand_total"])) - Decimal(str(advance_total(conn, eid))))
        amount, method, ref, notes, paid_at = _validate_payment_input(data, bal)
        cid = issuer_id(conn, e)
        rno = next_number(conn, "receipt", paid_at[:10], cid)
        pid = conn.execute("""INSERT INTO payments(receipt_no, estimate_id, customer_id, amount, method, reference,
                              paid_at, notes, client_token, created_by, created_at, company_id)
                              VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                           (rno, eid, e["customer_id"], f2(amount), method, ref, paid_at, notes, token,
                            g.user["id"], now_str(), cid)).lastrowid
        audit("payment_create", "payment", pid, f"Advance {rno} ₹{amount:.2f} ({method}) on {e['number']}", conn=conn)
    return jsonify(estimate=estimate_response(conn, load_estimate(conn, eid)), payment_id=pid), 201


@bp.post("/estimates/<int:eid>/convert")
def convert_estimate(eid):
    require_perm("perm_create_invoice", "You do not have permission to create invoices")
    data = request.get_json(silent=True) or {}
    conn = get_db()
    e = load_estimate(conn, eid)
    if e["status"] == "converted" and e["invoice_id"]:
        inv = load_invoice(conn, e["invoice_id"])
        return jsonify(invoice=invoice_response(conn, inv), duplicate=True)
    if e["status"] != "open":
        raise ApiError("This estimate is cancelled and cannot be converted", status=409)
    if g.user["role"] != "admin" and e["valid_until"] and e["valid_until"] < today_str():
        raise ApiError("This estimate has expired. Open it, press Edit and save again to refresh prices.",
                       status=409, code="expired")
    settings = get_settings(conn, e.get("company_id"))
    inv_date = parse_date(data.get("invoice_date") or today_str(), "invoice_date")
    if inv_date > today_str():
        raise ApiError("Invoice date cannot be in the future", field="invoice_date")
    inv_time = parse_time(data.get("invoice_time"), "invoice_time")
    purchase_date = parse_date(data.get("purchase_date") or inv_date, "purchase_date")
    due_days = int(settings["invoice_due_days"] or 0)
    default_due = (datetime.strptime(inv_date, "%Y-%m-%d") + timedelta(days=due_days)).strftime("%Y-%m-%d")
    due_date = parse_date(data.get("due_date") or default_due, "due_date")
    if due_date < inv_date:
        raise ApiError("Due date cannot be before the invoice date", field="due_date")
    method = data.get("payment_method") or "Cash"
    if method not in PAYMENT_METHODS:
        raise ApiError("Choose a payment method", field="payment_method")
    billing = clean_text(data.get("billing_address") if data.get("billing_address") is not None
                         else e["billing_address"], "billing_address", max_len=400)
    delivery = clean_text(data.get("delivery_address") if data.get("delivery_address") is not None
                          else e["delivery_address"], "delivery_address", max_len=400)
    notes = clean_text(data.get("notes") if data.get("notes") is not None else e["notes"], "notes", max_len=1000)
    pay_now = data.get("payment_amount")
    pay_now = r2(D(pay_now, field="payment_amount")) if pay_now not in (None, "", 0, "0") else Decimal(0)
    if pay_now < 0:
        raise ApiError("Payment cannot be negative", field="payment_amount")
    if pay_now > 0:
        require_perm("perm_record_payment", "You do not have permission to receive payments")
    token = _client_token(data)
    customer = row(conn, "SELECT * FROM customers WHERE id = ?", (e["customer_id"],))

    with tx(conn):
        cur = row(conn, "SELECT status, invoice_id FROM estimates WHERE id = ?", (eid,))
        if cur["status"] != "open":
            raise ApiError("This estimate was already converted", status=409)
        adv = Decimal(str(advance_total(conn, eid)))
        grand = Decimal(str(e["grand_total"]))
        if adv > grand:
            raise ApiError("Advance received is more than the estimate total", status=409)
        if pay_now > grand - adv:
            raise ApiError(f"Payment cannot be more than the balance ₹{grand - adv:.2f}", field="payment_amount")
        cid = issuer_id(conn, e)  # the bill is issued by the company that gave the estimate
        number = next_number(conn, "invoice", inv_date, cid)
        ts = now_str()
        iid = conn.execute(
            f"""INSERT INTO invoices(number, estimate_id, customer_id, invoice_date, invoice_time, purchase_date,
                due_date, payment_method, supply_type, place_state, place_state_code, bill_name, bill_phone,
                bill_gstin, billing_address, delivery_address, {', '.join(TOTAL_COLS)}, amount_paid, balance, status,
                notes, client_token, created_by, created_at, company_id)
                VALUES ({', '.join('?' for _ in range(16 + len(TOTAL_COLS)))}, 0, ?, 'unpaid', ?, ?, ?, ?, ?)""",
            [number, eid, e["customer_id"], inv_date, inv_time, purchase_date, due_date, method, e["supply_type"],
             e["place_state"], e["place_state_code"], customer["name"], customer["phone"], customer["gstin"] or "",
             billing, delivery] + [e[c] for c in TOTAL_COLS] + [e["grand_total"], notes, token, g.user["id"], ts,
                                                                 cid]
        ).lastrowid
        items = rows(conn, "SELECT * FROM doc_items WHERE doc_type = 'estimate' AND doc_id = ? ORDER BY line_no",
                     (eid,))
        insert_items(conn, "invoice", iid, items)
        conn.execute("UPDATE payments SET invoice_id = ? WHERE estimate_id = ? AND invoice_id IS NULL", (iid, eid))
        if pay_now > 0:
            rno = next_number(conn, "receipt", inv_date, cid)
            conn.execute("""INSERT INTO payments(receipt_no, invoice_id, estimate_id, customer_id, amount, method,
                            reference, paid_at, notes, created_by, created_at, company_id)
                            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                         (rno, iid, eid, e["customer_id"], f2(pay_now), "Cash" if method == "Credit" else method,
                          clean_text(data.get("payment_reference"), "payment_reference", max_len=80),
                          f"{inv_date} {inv_time}", "Paid at billing", g.user["id"], ts, cid))
        conn.execute("UPDATE estimates SET status = 'converted', invoice_id = ?, updated_by = ?, updated_at = ? "
                     "WHERE id = ?", (iid, g.user["id"], ts, eid))
        recompute_invoice(conn, iid)
        audit("invoice_create", "invoice", iid,
              f"Converted {e['number']} to invoice {number} — ₹{e['grand_total']:.2f}"
              + (f", paid now ₹{pay_now:.2f}" if pay_now else ""), conn=conn)
    return jsonify(invoice=invoice_response(conn, load_invoice(conn, iid))), 201


# ------------------------------------------------------------------ invoices
@bp.get("/invoices")
def list_invoices():
    conn = get_db()
    a = request.args
    where, params = doc_scope("i")
    clauses = [where]
    st = a.get("status")
    if st in ("unpaid", "partial", "paid", "cancelled"):
        clauses.append("i.status = ?")
        params.append(st)
    elif st == "due":
        clauses.append("i.status IN ('unpaid','partial')")
    elif st == "overdue":
        clauses.append("i.status IN ('unpaid','partial') AND i.due_date < ?")
        params.append(today_str())
    if a.get("customer_id"):
        clauses.append("i.customer_id = ?")
        params.append(int(a["customer_id"]))
    if a.get("employee_id") and g.user["role"] == "admin":
        clauses.append("i.created_by = ?")
        params.append(int(a["employee_id"]))
    _date_filters(a, "i.invoice_date", clauses, params)
    q = (a.get("q") or "").strip()
    if q:
        like = f"%{q}%"
        clauses.append("(i.number LIKE ? OR i.bill_name LIKE ? OR i.bill_phone LIKE ? OR c.code LIKE ? OR "
                       "i.bill_gstin LIKE ?)")
        params += [like, like, like, like, like.upper()]
    page = max(1, int(a.get("page", 1) or 1))
    size = min(100, max(5, int(a.get("size", 30) or 30)))
    w = " AND ".join(clauses)
    total = scalar(conn, f"SELECT COUNT(*) FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE {w}", params)
    data = rows(conn, f"""SELECT i.id, i.number, i.status, i.invoice_date, i.invoice_time, i.due_date, i.bill_name,
                          i.bill_phone, i.grand_total, i.amount_paid, i.balance, i.total_tax, c.code AS customer_code,
                          u.full_name AS created_by_name
                          FROM invoices i JOIN customers c ON c.id = i.customer_id
                          LEFT JOIN users u ON u.id = i.created_by
                          WHERE {w} ORDER BY i.id DESC LIMIT ? OFFSET ?""", params + [size, (page - 1) * size])
    return jsonify(items=data, total=total, page=page, size=size)


@bp.get("/invoices/<int:iid>")
def get_invoice(iid):
    conn = get_db()
    return jsonify(invoice=invoice_response(conn, load_invoice(conn, iid)))


@bp.put("/invoices/<int:iid>")
def update_invoice(iid):
    """Invoices are immutable except for due date, payment terms, delivery address and notes."""
    data = request.get_json(silent=True) or {}
    conn = get_db()
    inv = load_invoice(conn, iid)
    if inv["status"] == "cancelled":
        raise ApiError("Cancelled invoices cannot be changed", status=409)
    if g.user["role"] != "admin" and inv["created_by"] != g.user["id"]:
        raise ApiError("You can only change your own invoices", status=403)
    new = {
        "due_date": parse_date(data.get("due_date") or inv["due_date"] or inv["invoice_date"], "due_date"),
        "payment_method": data.get("payment_method") or inv["payment_method"],
        "delivery_address": clean_text(data.get("delivery_address", inv["delivery_address"]), "delivery_address",
                                       max_len=400),
        "notes": clean_text(data.get("notes", inv["notes"]), "notes", max_len=1000),
    }
    if new["payment_method"] not in PAYMENT_METHODS:
        raise ApiError("Choose a payment method", field="payment_method")
    if new["due_date"] < inv["invoice_date"]:
        raise ApiError("Due date cannot be before the invoice date", field="due_date")
    changes = {k: {"from": inv[k], "to": v} for k, v in new.items() if (inv[k] or "") != (v or "")}
    if changes:
        with tx(conn):
            conn.execute("UPDATE invoices SET due_date = ?, payment_method = ?, delivery_address = ?, notes = ?, "
                         "updated_by = ?, updated_at = ? WHERE id = ?",
                         (new["due_date"], new["payment_method"], new["delivery_address"], new["notes"],
                          g.user["id"], now_str(), iid))
            audit("invoice_update", "invoice", iid, f"Edited invoice {inv['number']} details", changes, conn=conn)
    return jsonify(invoice=invoice_response(conn, load_invoice(conn, iid)))


@bp.post("/invoices/<int:iid>/cancel")
@admin_required
def cancel_invoice(iid):
    data = request.get_json(silent=True) or {}
    conn = get_db()
    inv = load_invoice(conn, iid)
    if inv["status"] == "cancelled":
        raise ApiError("Invoice is already cancelled", status=409)
    reason = clean_text(data.get("reason"), "reason", required=True, max_len=200, label="Reason")
    paid = scalar(conn, "SELECT COALESCE(SUM(amount),0) FROM payments WHERE invoice_id = ? AND is_void = 0", (iid,))
    if paid > 0:
        raise ApiError(f"This invoice has payments of ₹{paid:.2f}. Void those receipts first.", status=409)
    with tx(conn):
        conn.execute("UPDATE invoices SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, cancel_reason = ?,"
                     " balance = 0 WHERE id = ?", (g.user["id"], now_str(), reason, iid))
        audit("invoice_cancel", "invoice", iid, f"Cancelled invoice {inv['number']}", {"reason": reason}, conn=conn)
    return jsonify(invoice=invoice_response(conn, load_invoice(conn, iid)))


@bp.post("/invoices/<int:iid>/payments")
def invoice_payment(iid):
    require_perm("perm_record_payment", "You do not have permission to receive payments")
    data = request.get_json(silent=True) or {}
    conn = get_db()
    inv = load_invoice(conn, iid)
    token = _client_token(data)
    if token and row(conn, "SELECT id FROM payments WHERE client_token = ?", (token,)):
        return jsonify(invoice=invoice_response(conn, inv), duplicate=True)
    if inv["status"] == "cancelled":
        raise ApiError("Cannot take payment on a cancelled invoice", status=409)
    with tx(conn):
        cur = row(conn, "SELECT balance FROM invoices WHERE id = ?", (iid,))
        bal = r2(Decimal(str(cur["balance"])))
        if bal <= 0:
            raise ApiError("This invoice is already fully paid", status=409)
        amount, method, ref, notes, paid_at = _validate_payment_input(data, bal)
        if paid_at[:10] < inv["invoice_date"]:
            raise ApiError("Payment date cannot be before the invoice date", field="paid_date")
        cid = issuer_id(conn, inv)
        rno = next_number(conn, "receipt", paid_at[:10], cid)
        pid = conn.execute("""INSERT INTO payments(receipt_no, invoice_id, estimate_id, customer_id, amount, method,
                              reference, paid_at, notes, client_token, created_by, created_at, company_id)
                              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                           (rno, iid, inv["estimate_id"], inv["customer_id"], f2(amount), method, ref, paid_at, notes,
                            token, g.user["id"], now_str(), cid)).lastrowid
        recompute_invoice(conn, iid)
        audit("payment_create", "payment", pid, f"Receipt {rno} ₹{amount:.2f} ({method}) for {inv['number']}",
              conn=conn)
    return jsonify(invoice=invoice_response(conn, load_invoice(conn, iid)), payment_id=pid), 201


# ------------------------------------------------------------------ payments
@bp.get("/payments")
def list_payments():
    conn = get_db()
    a = request.args
    where, params = doc_scope("p")
    clauses = [where]
    if a.get("from"):
        clauses.append("substr(p.paid_at,1,10) >= ?")
        params.append(parse_date(a["from"], "from"))
    if a.get("to"):
        clauses.append("substr(p.paid_at,1,10) <= ?")
        params.append(parse_date(a["to"], "to"))
    if a.get("method") in PAYMENT_METHODS:
        clauses.append("p.method = ?")
        params.append(a["method"])
    if not to_bool(a.get("include_void")):
        clauses.append("p.is_void = 0")
    q = (a.get("q") or "").strip()
    if q:
        like = f"%{q}%"
        clauses.append("(p.receipt_no LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR i.number LIKE ?)")
        params += [like, like, like, like]
    page = max(1, int(a.get("page", 1) or 1))
    size = min(100, max(5, int(a.get("size", 30) or 30)))
    w = " AND ".join(clauses)
    base = f"""FROM payments p JOIN customers c ON c.id = p.customer_id LEFT JOIN invoices i ON i.id = p.invoice_id
               LEFT JOIN estimates e ON e.id = p.estimate_id LEFT JOIN users u ON u.id = p.created_by WHERE {w}"""
    total = scalar(conn, f"SELECT COUNT(*) {base}", params)
    total_amount = scalar(conn, f"SELECT COALESCE(SUM(CASE WHEN p.is_void=0 THEN p.amount END),0) {base}", params)
    data = rows(conn, f"""SELECT p.*, c.name AS customer_name, c.code AS customer_code, i.number AS invoice_number,
                          e.number AS estimate_number, u.full_name AS created_by_name {base}
                          ORDER BY p.id DESC LIMIT ? OFFSET ?""", params + [size, (page - 1) * size])
    return jsonify(items=data, total=total, total_amount=round(total_amount, 2), page=page, size=size,
                   methods=PAYMENT_METHODS)


@bp.post("/payments/<int:pid>/void")
@admin_required
def void_payment(pid):
    data = request.get_json(silent=True) or {}
    conn = get_db()
    p = row(conn, "SELECT * FROM payments WHERE id = ?", (pid,))
    if not p:
        raise ApiError("Receipt not found", status=404)
    if p["is_void"]:
        raise ApiError("Receipt is already void", status=409)
    reason = clean_text(data.get("reason"), "reason", required=True, max_len=200, label="Reason")
    with tx(conn):
        conn.execute("UPDATE payments SET is_void = 1, void_reason = ?, voided_by = ?, voided_at = ? WHERE id = ?",
                     (reason, g.user["id"], now_str(), pid))
        if p["invoice_id"]:
            recompute_invoice(conn, p["invoice_id"])
        audit("payment_void", "payment", pid, f"Voided receipt {p['receipt_no']} ₹{p['amount']:.2f}",
              {"reason": reason}, conn=conn)
    return jsonify(ok=True)


@bp.get("/payments/<int:pid>")
def get_payment(pid):
    conn = get_db()
    where, params = doc_scope("p")
    p = row(conn, f"""SELECT p.*, c.name AS customer_name, c.code AS customer_code, c.phone AS customer_phone,
                      i.number AS invoice_number, e.number AS estimate_number, u.full_name AS created_by_name,
                      (SELECT name FROM companies WHERE id = p.company_id) AS company_name
                      FROM payments p JOIN customers c ON c.id = p.customer_id
                      LEFT JOIN invoices i ON i.id = p.invoice_id LEFT JOIN estimates e ON e.id = p.estimate_id
                      LEFT JOIN users u ON u.id = p.created_by WHERE p.id = ? AND {where}""", [pid] + params)
    if not p:
        raise ApiError("Receipt not found", status=404)
    return jsonify(payment=p)
