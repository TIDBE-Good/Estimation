"""Gap-free document numbering per financial year. Must be called inside a write transaction."""
from .settings_store import get_settings
from .util import financial_year


TABLES = {"estimate": ("estimates", "number"), "invoice": ("invoices", "number"),
          "receipt": ("payments", "receipt_no"), "customer": ("customers", "code")}


def next_number(conn, kind, date_str=None):
    """Returns the next unused number (skips any that already exist, e.g. after a prefix change)."""
    table, col = TABLES[kind]
    for _ in range(10000):
        num = _next_raw(conn, kind, date_str)
        if not conn.execute(f"SELECT 1 FROM {table} WHERE {col} = ?", (num,)).fetchone():
            return num
    raise RuntimeError("Could not allocate a document number")


def _next_raw(conn, kind, date_str=None):
    s = get_settings(conn)
    if kind == "customer":
        fy = "ALL"
    else:
        fy = financial_year(date_str)
    cur = conn.execute("SELECT next_value FROM counters WHERE name = ? AND fy = ?", (kind, fy)).fetchone()
    value = cur[0] if cur else 1
    if cur:
        conn.execute("UPDATE counters SET next_value = ? WHERE name = ? AND fy = ?", (value + 1, kind, fy))
    else:
        conn.execute("INSERT INTO counters(name, fy, next_value) VALUES (?,?,?)", (kind, fy, value + 1))
    if kind == "customer":
        return f"{s['customer_prefix']}{value:05d}"
    prefix = {"estimate": s["estimate_prefix"], "invoice": s["invoice_prefix"], "receipt": s["receipt_prefix"]}[kind]
    # e.g. INV/26-27/0001  (<= 16 chars as required for GST invoice serial numbers)
    return f"{prefix}/{fy}/{value:04d}"
