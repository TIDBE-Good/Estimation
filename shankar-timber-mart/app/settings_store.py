"""Company / application settings (key-value) with defaults."""
from .db import rows, get_db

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
    "logo_file": "",
    "default_gst_rate": "18",
}

PUBLIC_KEYS = [k for k in DEFAULTS if not k.startswith("bank_")] + ["bank_name", "upi_id"]


def get_settings(conn=None):
    conn = conn or get_db()
    data = dict(DEFAULTS)
    for r in rows(conn, "SELECT key, value FROM settings"):
        if r["key"] in DEFAULTS:
            data[r["key"]] = r["value"] if r["value"] is not None else ""
    return data


def save_settings(conn, values):
    for k, v in values.items():
        if k in DEFAULTS:
            conn.execute("INSERT INTO settings(key, value) VALUES(?, ?) "
                         "ON CONFLICT(key) DO UPDATE SET value = excluded.value", (k, v))
