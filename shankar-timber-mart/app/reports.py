"""Dashboard and reports."""
import csv
import io
from datetime import datetime, timedelta

from flask import Blueprint, Response, g, jsonify, request

from .auth import has_perm
from .db import get_db, row, rows, scalar
from .util import ApiError, parse_date, today_str

bp = Blueprint("reports", __name__, url_prefix="/api")


def _range(args, default="month"):
    today = today_str()
    if default == "month":
        start = today[:8] + "01"
    else:
        start = (datetime.strptime(today, "%Y-%m-%d") - timedelta(days=30)).strftime("%Y-%m-%d")
    frm = parse_date(args.get("from"), "from", required=False) or start
    to = parse_date(args.get("to"), "to", required=False) or today
    if frm > to:
        raise ApiError("From date must be before To date", field="from")
    return frm, to


def _employee_filter(args):
    """Employees without report permission only ever see their own numbers."""
    if not has_perm("perm_view_reports"):
        return g.user["id"]
    emp = args.get("employee_id")
    return int(emp) if emp not in (None, "", "all") else None


def _product_filter(args):
    p = args.get("product_id")
    return int(p) if p not in (None, "", "all") else None


# ------------------------------------------------------------------ dashboard
@bp.get("/dashboard")
def dashboard():
    conn = get_db()
    a = request.args
    frm, to = _range(a)
    emp = _employee_filter(a)
    prod = _product_filter(a)
    today = today_str()
    month_start = today[:8] + "01"

    def est_where(alias="e"):
        c, p = [f"{alias}.is_deleted = 0"], []
        if emp:
            c.append(f"{alias}.created_by = ?")
            p.append(emp)
        if prod:
            c.append(f"EXISTS (SELECT 1 FROM doc_items d WHERE d.doc_type='estimate' AND d.doc_id={alias}.id "
                     f"AND d.product_id = ?)")
            p.append(prod)
        return c, p

    def inv_where(alias="i"):
        c, p = ["1=1"], []
        if emp:
            c.append(f"{alias}.created_by = ?")
            p.append(emp)
        if prod:
            c.append(f"EXISTS (SELECT 1 FROM doc_items d WHERE d.doc_type='invoice' AND d.doc_id={alias}.id "
                     f"AND d.product_id = ?)")
            p.append(prod)
        return c, p

    c, p = est_where()
    w = " AND ".join(c)
    est = row(conn, f"""SELECT COUNT(*) AS total_all,
        SUM(CASE WHEN estimate_date = ? THEN 1 ELSE 0 END) AS today,
        SUM(CASE WHEN estimate_date >= ? THEN 1 ELSE 0 END) AS this_month,
        SUM(CASE WHEN estimate_date BETWEEN ? AND ? THEN 1 ELSE 0 END) AS in_range,
        SUM(CASE WHEN estimate_date BETWEEN ? AND ? AND status = 'converted' THEN 1 ELSE 0 END) AS converted,
        SUM(CASE WHEN estimate_date BETWEEN ? AND ? AND status = 'open' THEN 1 ELSE 0 END) AS open,
        SUM(CASE WHEN estimate_date BETWEEN ? AND ? THEN grand_total ELSE 0 END) AS value
        FROM estimates e WHERE {w}""", [today, month_start, frm, to, frm, to, frm, to, frm, to] + p)
    est = {k: (v or 0) for k, v in est.items()}
    est["conversion_rate"] = round(est["converted"] * 100 / est["in_range"], 1) if est["in_range"] else 0

    c, p = inv_where()
    w = " AND ".join(c)
    if prod:
        sales = row(conn, f"""SELECT COUNT(DISTINCT i.id) AS invoices, COALESCE(SUM(d.total),0) AS sales,
            COALESCE(SUM(d.taxable),0) AS taxable, COALESCE(SUM(d.cgst),0) AS cgst, COALESCE(SUM(d.sgst),0) AS sgst,
            COALESCE(SUM(d.igst),0) AS igst
            FROM invoices i JOIN doc_items d ON d.doc_type='invoice' AND d.doc_id=i.id AND d.product_id = ?
            WHERE i.status <> 'cancelled' AND i.invoice_date BETWEEN ? AND ? AND {w}""", [prod, frm, to] + p)
    else:
        sales = row(conn, f"""SELECT COUNT(*) AS invoices, COALESCE(SUM(grand_total),0) AS sales,
            COALESCE(SUM(taxable_amount),0) AS taxable, COALESCE(SUM(cgst),0) AS cgst, COALESCE(SUM(sgst),0) AS sgst,
            COALESCE(SUM(igst),0) AS igst
            FROM invoices i WHERE i.status <> 'cancelled' AND i.invoice_date BETWEEN ? AND ? AND {w}""",
                    [frm, to] + p)
    sales = {k: round(v or 0, 2) for k, v in sales.items()}
    sales["gst_total"] = round(sales["cgst"] + sales["sgst"] + sales["igst"], 2)
    sales["today"] = round(scalar(conn, f"""SELECT COALESCE(SUM(grand_total),0) FROM invoices i
        WHERE i.status <> 'cancelled' AND i.invoice_date = ? AND {w}""", [today] + p) or 0, 2)

    status_counts = {r["status"]: r["n"] for r in rows(conn, f"""SELECT status, COUNT(*) AS n FROM invoices i
        WHERE i.invoice_date BETWEEN ? AND ? AND {w} GROUP BY status""", [frm, to] + p)}
    outstanding = row(conn, f"""SELECT COALESCE(SUM(balance),0) AS amount, COUNT(*) AS invoices,
        COALESCE(SUM(CASE WHEN due_date < ? THEN balance ELSE 0 END),0) AS overdue
        FROM invoices i WHERE i.status IN ('unpaid','partial') AND {w}""", [today] + p)
    outstanding = {k: round(v or 0, 2) for k, v in outstanding.items()}

    pay_c, pay_p = ["p.is_void = 0", "substr(p.paid_at,1,10) BETWEEN ? AND ?"], [frm, to]
    if emp:
        pay_c.append("p.created_by = ?")
        pay_p.append(emp)
    collected = round(scalar(conn, f"SELECT COALESCE(SUM(amount),0) FROM payments p WHERE {' AND '.join(pay_c)}",
                             pay_p) or 0, 2)

    tp_c, tp_p = ["i.status <> 'cancelled'", "i.invoice_date BETWEEN ? AND ?"], [frm, to]
    if emp:
        tp_c.append("i.created_by = ?")
        tp_p.append(emp)
    top_products = rows(conn, f"""SELECT d.product_id, d.name, MAX(d.kind) AS kind, SUM(d.qty) AS qty, MAX(d.unit) AS unit,
        SUM(d.measure) AS measure, MAX(d.pricing_basis) AS pricing_basis,
        ROUND(SUM(d.taxable),2) AS taxable, ROUND(SUM(d.total),2) AS total, COUNT(DISTINCT i.id) AS invoices
        FROM doc_items d JOIN invoices i ON d.doc_type='invoice' AND d.doc_id = i.id
        WHERE {' AND '.join(tp_c)} AND d.kind = 'goods'
        GROUP BY d.product_id, d.name ORDER BY total DESC LIMIT 8""", tp_p)

    c, p = est_where()
    recent_estimates = rows(conn, f"""SELECT e.id, e.number, e.status, e.estimate_date, e.bill_name, e.grand_total,
        u.full_name AS created_by_name FROM estimates e LEFT JOIN users u ON u.id = e.created_by
        WHERE {' AND '.join(c)} ORDER BY e.id DESC LIMIT 8""", p)
    c, p = inv_where()
    recent_invoices = rows(conn, f"""SELECT i.id, i.number, i.status, i.invoice_date, i.bill_name, i.grand_total,
        i.balance, u.full_name AS created_by_name FROM invoices i LEFT JOIN users u ON u.id = i.created_by
        WHERE {' AND '.join(c)} ORDER BY i.id DESC LIMIT 8""", p)

    emp_c, emp_p = ["u.role IN ('admin','employee')"], []
    if emp:
        emp_c.append("u.id = ?")
        emp_p.append(emp)
    employees = rows(conn, f"""SELECT u.id, u.full_name, u.role, u.is_active, u.last_login_at,
        (SELECT COUNT(*) FROM estimates e WHERE e.created_by = u.id AND e.is_deleted = 0
           AND e.estimate_date BETWEEN ? AND ?) AS estimates,
        (SELECT COUNT(*) FROM invoices i WHERE i.created_by = u.id AND i.status <> 'cancelled'
           AND i.invoice_date BETWEEN ? AND ?) AS invoices,
        (SELECT COALESCE(SUM(grand_total),0) FROM invoices i WHERE i.created_by = u.id AND i.status <> 'cancelled'
           AND i.invoice_date BETWEEN ? AND ?) AS sales,
        (SELECT COUNT(*) FROM customers c WHERE c.created_by = u.id AND substr(c.created_at,1,10) BETWEEN ? AND ?)
           AS customers
        FROM users u WHERE {' AND '.join(emp_c)} ORDER BY sales DESC, estimates DESC, u.id""",
                     [frm, to] * 4 + emp_p) if has_perm("perm_view_reports") else []

    # customer growth: new customers per month (last 12 months) + running total
    first = datetime.strptime(month_start, "%Y-%m-%d")
    months = []
    y, m = first.year, first.month
    for _ in range(12):
        months.insert(0, f"{y:04d}-{m:02d}")
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    cg_c, cg_p = ["is_deleted = 0"], []
    if emp:
        cg_c.append("created_by = ?")
        cg_p.append(emp)
    per_month = {r["ym"]: r["n"] for r in rows(conn, f"""SELECT substr(created_at,1,7) AS ym, COUNT(*) AS n
        FROM customers WHERE {' AND '.join(cg_c)} GROUP BY ym""", cg_p)}
    before = sum(n for ym, n in per_month.items() if ym < months[0])
    growth, running = [], before
    for ym in months:
        running += per_month.get(ym, 0)
        growth.append({"month": ym, "new": per_month.get(ym, 0), "total": running})

    # sales trend for the range (daily, or monthly when the range is long)
    c, p = inv_where()
    days = (datetime.strptime(to, "%Y-%m-%d") - datetime.strptime(frm, "%Y-%m-%d")).days
    key = "substr(i.invoice_date,1,7)" if days > 62 else "i.invoice_date"
    trend = rows(conn, f"""SELECT {key} AS period, ROUND(COALESCE(SUM(i.grand_total),0),2) AS sales, COUNT(*) AS n
        FROM invoices i WHERE i.status <> 'cancelled' AND i.invoice_date BETWEEN ? AND ? AND {' AND '.join(c)}
        GROUP BY period ORDER BY period""", [frm, to] + p)

    return jsonify(range={"from": frm, "to": to}, scope_employee=emp, estimates=est, sales=sales,
                   collected=collected, invoice_status=status_counts, outstanding=outstanding,
                   top_products=top_products, recent_estimates=recent_estimates, recent_invoices=recent_invoices,
                   employees=employees, customer_growth=growth, sales_trend=trend,
                   total_customers=growth[-1]["total"] if growth else 0)


# ------------------------------------------------------------------ reports
REPORTS = {}


def report(name, title):
    def deco(fn):
        REPORTS[name] = (title, fn)
        return fn
    return deco


def _inv_filters(a, alias="i"):
    frm, to = _range(a)
    c = [f"{alias}.invoice_date BETWEEN ? AND ?"]
    p = [frm, to]
    emp = _employee_filter(a)
    if emp:
        c.append(f"{alias}.created_by = ?")
        p.append(emp)
    prod = _product_filter(a)
    if prod:
        c.append(f"EXISTS (SELECT 1 FROM doc_items d2 WHERE d2.doc_type='invoice' AND d2.doc_id={alias}.id "
                 f"AND d2.product_id = ?)")
        p.append(prod)
    return " AND ".join(c), p, prod


@report("sales", "Sales Register")
def r_sales(conn, a):
    w, p, _ = _inv_filters(a)
    data = rows(conn, f"""SELECT i.invoice_date AS date, i.invoice_time AS time, i.number AS invoice, i.bill_name AS customer,
        i.bill_gstin AS gstin, i.place_state AS place_of_supply, i.taxable_amount AS taxable, i.cgst, i.sgst, i.igst,
        i.round_off, i.grand_total AS total, i.amount_paid AS paid, i.balance, i.status,
        u.full_name AS employee FROM invoices i LEFT JOIN users u ON u.id = i.created_by
        WHERE {w} ORDER BY i.invoice_date, i.id""", p)
    active = [r for r in data if r["status"] != "cancelled"]
    totals = {k: round(sum(r[k] for r in active), 2) for k in ("taxable", "cgst", "sgst", "igst", "round_off",
                                                                 "total", "paid", "balance")}
    return data, totals


@report("gst", "GST Summary (by rate)")
def r_gst(conn, a):
    w, p, _ = _inv_filters(a)
    data = rows(conn, f"""SELECT d.gst_rate AS gst_rate,
        CASE WHEN i.bill_gstin <> '' THEN 'B2B' ELSE 'B2C' END AS type,
        CASE WHEN i.supply_type = 'intra' THEN 'Intra-state' ELSE 'Inter-state' END AS supply,
        COUNT(DISTINCT i.id) AS invoices, ROUND(SUM(d.taxable),2) AS taxable, ROUND(SUM(d.cgst),2) AS cgst,
        ROUND(SUM(d.sgst),2) AS sgst, ROUND(SUM(d.igst),2) AS igst, ROUND(SUM(d.cgst+d.sgst+d.igst),2) AS total_tax
        FROM doc_items d JOIN invoices i ON d.doc_type='invoice' AND d.doc_id = i.id
        WHERE i.status <> 'cancelled' AND {w} GROUP BY d.gst_rate, type, supply ORDER BY d.gst_rate, type, supply""", p)
    totals = {k: round(sum(r[k] for r in data), 2) for k in ("taxable", "cgst", "sgst", "igst", "total_tax")}
    return data, totals


@report("hsn", "HSN / SAC Summary")
def r_hsn(conn, a):
    w, p, _ = _inv_filters(a)
    data = rows(conn, f"""SELECT COALESCE(NULLIF(d.hsn,''),'-') AS hsn, MAX(d.name) AS description,
        CASE d.pricing_basis WHEN 'sqft' THEN 'SQF' WHEN 'cft' THEN 'CFT' WHEN 'rft' THEN 'RFT' ELSE UPPER(d.unit) END
          AS uqc, ROUND(SUM(d.measure),3) AS quantity, d.gst_rate AS gst_rate, ROUND(SUM(d.taxable),2) AS taxable,
        ROUND(SUM(d.cgst),2) AS cgst, ROUND(SUM(d.sgst),2) AS sgst, ROUND(SUM(d.igst),2) AS igst,
        ROUND(SUM(d.total),2) AS total
        FROM doc_items d JOIN invoices i ON d.doc_type='invoice' AND d.doc_id = i.id
        WHERE i.status <> 'cancelled' AND {w} GROUP BY 1, 3, 5 ORDER BY 1""", p)
    totals = {k: round(sum(r[k] for r in data), 2) for k in ("taxable", "cgst", "sgst", "igst", "total")}
    return data, totals


@report("outstanding", "Outstanding / Receivables")
def r_outstanding(conn, a):
    c, p = ["i.status IN ('unpaid','partial')"], []
    emp = _employee_filter(a)
    if emp:
        c.append("i.created_by = ?")
        p.append(emp)
    today = today_str()
    data = rows(conn, f"""SELECT c.code AS customer_id, i.bill_name AS customer, i.bill_phone AS phone,
        i.number AS invoice, i.invoice_date AS date, i.due_date, CASE WHEN julianday(?) > julianday(i.due_date)
        THEN CAST(julianday(?) - julianday(i.due_date) AS INTEGER) ELSE 0 END AS days_overdue, i.grand_total AS total, i.amount_paid AS paid, i.balance, i.status,
        u.full_name AS employee
        FROM invoices i JOIN customers c ON c.id = i.customer_id LEFT JOIN users u ON u.id = i.created_by
        WHERE {' AND '.join(c)} ORDER BY days_overdue DESC, i.invoice_date""", [today, today] + p)
    totals = {k: round(sum(r[k] for r in data), 2) for k in ("total", "paid", "balance")}
    return data, totals


@report("products", "Product-wise Sales")
def r_products(conn, a):
    w, p, prod = _inv_filters(a)
    extra = ""
    if prod:
        extra = " AND d.product_id = ?"
        p = p + [prod]
    data = rows(conn, f"""SELECT d.category, d.name AS product, COALESCE(d.variant_name,'') AS variant,
        ROUND(SUM(d.qty),3) AS qty, MAX(d.unit) AS unit, ROUND(SUM(d.measure),3) AS billed_qty,
        CASE MAX(d.pricing_basis) WHEN 'sqft' THEN 'sq.ft' WHEN 'cft' THEN 'cu.ft' WHEN 'rft' THEN 'r.ft'
          ELSE MAX(d.unit) END AS billed_unit,
        COUNT(DISTINCT i.id) AS invoices, ROUND(SUM(d.taxable),2) AS taxable,
        ROUND(SUM(d.cgst+d.sgst+d.igst),2) AS tax, ROUND(SUM(d.total),2) AS total
        FROM doc_items d JOIN invoices i ON d.doc_type='invoice' AND d.doc_id = i.id
        WHERE i.status <> 'cancelled' AND {w}{extra}
        GROUP BY d.category, d.name, d.variant_name ORDER BY total DESC""", p)
    totals = {k: round(sum(r[k] for r in data), 2) for k in ("taxable", "tax", "total")}
    return data, totals


@report("employees", "Employee Performance")
def r_employees(conn, a):
    frm, to = _range(a)
    emp = _employee_filter(a)
    c, p = ["1=1"], []
    if emp:
        c.append("u.id = ?")
        p.append(emp)
    data = rows(conn, f"""SELECT u.full_name AS employee, u.username, u.role,
        CASE WHEN u.is_active = 1 THEN 'Active' ELSE 'Inactive' END AS account,
        (SELECT COUNT(*) FROM customers c WHERE c.created_by = u.id AND substr(c.created_at,1,10) BETWEEN ? AND ?)
          AS customers_added,
        (SELECT COUNT(*) FROM estimates e WHERE e.created_by = u.id AND e.is_deleted = 0
           AND e.estimate_date BETWEEN ? AND ?) AS estimates,
        (SELECT COUNT(*) FROM estimates e WHERE e.created_by = u.id AND e.is_deleted = 0 AND e.status = 'converted'
           AND e.estimate_date BETWEEN ? AND ?) AS converted,
        (SELECT COUNT(*) FROM invoices i WHERE i.created_by = u.id AND i.status <> 'cancelled'
           AND i.invoice_date BETWEEN ? AND ?) AS invoices,
        (SELECT ROUND(COALESCE(SUM(grand_total),0),2) FROM invoices i WHERE i.created_by = u.id
           AND i.status <> 'cancelled' AND i.invoice_date BETWEEN ? AND ?) AS sales,
        (SELECT ROUND(COALESCE(SUM(amount),0),2) FROM payments pm WHERE pm.created_by = u.id AND pm.is_void = 0
           AND substr(pm.paid_at,1,10) BETWEEN ? AND ?) AS collected,
        u.last_login_at AS last_login
        FROM users u WHERE {' AND '.join(c)} ORDER BY sales DESC, u.id""", [frm, to] * 6 + p)
    for r in data:
        r["conversion_pct"] = round(r["converted"] * 100 / r["estimates"], 1) if r["estimates"] else 0
    totals = {k: round(sum(r[k] for r in data), 2) for k in ("estimates", "converted", "invoices", "sales",
                                                              "collected")}
    return data, totals


@report("payments", "Payments Collected")
def r_payments(conn, a):
    frm, to = _range(a)
    c, p = ["p.is_void = 0", "substr(p.paid_at,1,10) BETWEEN ? AND ?"], [frm, to]
    emp = _employee_filter(a)
    if emp:
        c.append("p.created_by = ?")
        p.append(emp)
    data = rows(conn, f"""SELECT p.paid_at AS date_time, p.receipt_no AS receipt, cu.name AS customer,
        COALESCE(i.number, e.number) AS against, p.method, p.reference, p.amount, u.full_name AS received_by
        FROM payments p JOIN customers cu ON cu.id = p.customer_id LEFT JOIN invoices i ON i.id = p.invoice_id
        LEFT JOIN estimates e ON e.id = p.estimate_id LEFT JOIN users u ON u.id = p.created_by
        WHERE {' AND '.join(c)} ORDER BY p.paid_at""", p)
    totals = {"amount": round(sum(r["amount"] for r in data), 2)}
    for m in sorted({r["method"] for r in data}):
        totals[m] = round(sum(r["amount"] for r in data if r["method"] == m), 2)
    return data, totals


@report("estimates", "Estimate Register")
def r_estimates(conn, a):
    frm, to = _range(a)
    c, p = ["e.is_deleted = 0", "e.estimate_date BETWEEN ? AND ?"], [frm, to]
    emp = _employee_filter(a)
    if emp:
        c.append("e.created_by = ?")
        p.append(emp)
    prod = _product_filter(a)
    if prod:
        c.append("EXISTS (SELECT 1 FROM doc_items d WHERE d.doc_type='estimate' AND d.doc_id=e.id AND d.product_id=?)")
        p.append(prod)
    data = rows(conn, f"""SELECT e.estimate_date AS date, e.number AS estimate, e.bill_name AS customer,
        e.bill_phone AS phone, e.taxable_amount AS taxable, e.total_tax AS tax, e.grand_total AS total, e.status,
        COALESCE(i.number,'') AS invoice, u.full_name AS employee
        FROM estimates e LEFT JOIN invoices i ON i.id = e.invoice_id LEFT JOIN users u ON u.id = e.created_by
        WHERE {' AND '.join(c)} ORDER BY e.estimate_date, e.id""", p)
    totals = {"total": round(sum(r["total"] for r in data if r["status"] != "cancelled"), 2),
              "count": len(data), "converted": sum(1 for r in data if r["status"] == "converted")}
    return data, totals


@bp.get("/reports")
def report_list():
    return jsonify(reports=[{"name": k, "title": v[0]} for k, v in REPORTS.items()],
                   can_view_all=has_perm("perm_view_reports"))


@bp.get("/reports/<name>")
def run_report(name):
    if name not in REPORTS:
        raise ApiError("Report not found", status=404)
    title, fn = REPORTS[name]
    conn = get_db()
    data, totals = fn(conn, request.args)
    if request.args.get("format") == "csv":
        buf = io.StringIO()
        buf.write("﻿")  # Excel-friendly UTF-8
        if data:
            w = csv.DictWriter(buf, fieldnames=list(data[0].keys()))
            w.writeheader()
            w.writerows(data)
            buf.write("\nTOTALS\n")
            for k, v in totals.items():
                buf.write(f"{k},{v}\n")
        else:
            buf.write("No data for the selected filters\n")
        fname = f"{name}_report_{today_str()}.csv"
        return Response(buf.getvalue(), mimetype="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="{fname}"'})
    return jsonify(name=name, title=title, rows=data, totals=totals, columns=list(data[0].keys()) if data else [])
