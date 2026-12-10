"""Gap-free document numbering per company and financial year. Must be called inside a write transaction."""
from .settings_store import get_settings
from .util import financial_year


TABLES = {"estimate": ("estimates", "number"), "invoice": ("invoices", "number"),
          "receipt": ("payments", "receipt_no"), "customer": ("customers", "code")}


def next_number(conn, kind, date_str=None, company_id=None):
    """Returns the next unused number (skips any that already exist, e.g. after a prefix change).
    company_id: the issuing company (default: the active one) — its prefixes and its own series."""
    table, col = TABLES[kind]
    for _ in range(10000):
        num = _next_raw(conn, kind, date_str, company_id)
        if not conn.execute(f"SELECT 1 FROM {table} WHERE {col} = ?", (num,)).fetchone():
            return num
    raise RuntimeError("Could not allocate a document number")


def _next_raw(conn, kind, date_str=None, company_id=None):
    s = get_settings(conn, company_id)  # the issuing company: its prefixes and its own estimate / bill / receipt series
    if kind == "customer":
        fy, name = "ALL", kind  # customers are shared by every company
    else:
        fy, name = financial_year(date_str), f"{kind}#{s['company_id']}"
    cur = conn.execute("SELECT next_value FROM counters WHERE name = ? AND fy = ?", (name, fy)).fetchone()
    value = cur[0] if cur else 1
    if cur:
        conn.execute("UPDATE counters SET next_value = ? WHERE name = ? AND fy = ?", (value + 1, name, fy))
    else:
        conn.execute("INSERT INTO counters(name, fy, next_value) VALUES (?,?,?)", (name, fy, value + 1))
    if kind == "customer":
        return f"{s['customer_prefix']}{value:05d}"
    prefix = {"estimate": s["estimate_prefix"], "invoice": s["invoice_prefix"], "receipt": s["receipt_prefix"]}[kind]
    # e.g. INV/26-27/0001  (<= 16 chars as required for GST invoice serial numbers)
    return f"{prefix}/{fy}/{value:04d}"
