"""Loads DEMO data for testing/training: SAMPLE prices (not real company prices), demo staff,
customers, estimates, invoices and payments. Use it on a separate demo database:

    DATABASE_PATH=instance/demo.db python manage.py demo
    DATABASE_PATH=instance/demo.db DEMO_MODE=1 python manage.py run
"""
import sys
from datetime import timedelta

from app.db import connect
from app.util import now

DEMO_PASSWORD = "Employee@123"

# Illustrative SAMPLE rates only — the admin must replace these with real prices.
SAMPLE = {
    "cft": 2400, "Burma Teak": 4800, "African Teak": 3600, "Padauk Wood": 3900, "Pine Wood": 1600,
    "Commercial Plywood": {"4 mm": 28, "6 mm": 38, "9 mm": 52, "12 mm": 64, "16 mm": 80, "18 mm": 88, "19 mm": 92,
                           "25 mm": 118},
    "Waterproof Plywood": {"4 mm": 40, "6 mm": 55, "9 mm": 72, "12 mm": 92, "16 mm": 112, "18 mm": 124,
                           "19 mm": 130, "25 mm": 165},
    "Prelam MDF Board": {"8 mm": 42, "12 mm": 56, "18 mm": 74, "25 mm": 98},
    "Plain MDF Board": {"2.5 mm": 14, "6 mm": 24, "9 mm": 32, "12 mm": 40, "18 mm": 55, "25 mm": 74},
    "Flush Door": {"30 mm": 190, "32 mm": 210, "35 mm": 240},
    "Laminate Door": {"30 mm": 260, "32 mm": 285, "35 mm": 320},
    "WPC Door - Plain": {"30 mm": 330},
    "WPC Door Frame": {"3 x 2 in": 95, "4 x 2 in": 125, "4 x 2.5 in": 150, "5 x 2.5 in": 185},
    "UPVC Window": {"Slider": 650, "Casement": 780, "Tilt & Turn": 950, "Combination": 820, "Villa": 900, "Bay": 1050,
                    "Glass to Glass": 1150},
    "Decorative Laminate": {"0.8 mm": 950, "1 mm": 1250, "1.25 mm": 1600},
}
RANGES = {"Modular Kitchen": (1400, 2600, 1800), "Wardrobe": (1200, 2200, 1500), "TV Unit": (1100, 2000, 1400),
          "Transportation": (300, 3000, 600), "Loading / Unloading": (100, 1500, 300), "Labour": (600, 1200, 800),
          "Installation": (200, 5000, 500), "Timber Cutting": (20, 80, 40), "Planing": (3, 15, 6),
          "Door Making": (800, 3000, 1500), "Door Frame Making": (25, 80, 45), "Window Frame Making": (25, 80, 45),
          "Other Charges": (50, 5000, 200)}


class Client:
    def __init__(self, app):
        self.c = app.test_client()
        self.tok = self.c.get("/api/auth/csrf").get_json()["csrf"]

    def login(self, u, p):
        r = self.c.post("/api/auth/login", json={"username": u, "password": p})
        assert r.status_code == 200, r.get_json()
        self.tok = r.get_json()["csrf"]

    def call(self, method, url, data=None, ok=(200, 201)):
        r = getattr(self.c, method)(url, json=data, headers={"X-CSRF-Token": self.tok})
        if r.status_code not in ok:
            raise RuntimeError(f"{method.upper()} {url} -> {r.status_code} {r.get_json()}")
        return r.get_json()


def load_demo(app):
    conn = connect(app.config["DATABASE"])
    if conn.execute("SELECT COUNT(*) FROM invoices").fetchone()[0] and "--force" not in sys.argv:
        sys.exit("This database already has invoices. Demo data is only for an empty/demo database "
                 "(use DATABASE_PATH=instance/demo.db). Add --force to override.")
    cl = Client(app)
    cl.login("admin", "Admin@123")

    # ---- sample prices
    prices = cl.call("get", "/api/admin/price-list")["products"]
    payload = []
    for p in prices:
        e = {"product_id": p["id"], "price_mode": p["price_mode"], "price": None, "min_price": None,
             "max_price": None, "variants": []}
        if p["name"] in RANGES:
            lo, hi, default = RANGES[p["name"]]
            e.update(price_mode="range", price=default, min_price=lo, max_price=hi)
        elif p["name"] in SAMPLE and isinstance(SAMPLE[p["name"]], dict):
            for v in p["variants"]:
                if v["name"] in SAMPLE[p["name"]]:
                    e["variants"].append({"id": v["id"], "price": SAMPLE[p["name"]][v["name"]]})
            e["price"] = max(SAMPLE[p["name"]].values())  # fallback for options without their own price
        elif p["pricing_basis"] == "cft":
            e["price"] = SAMPLE.get(p["name"], SAMPLE["cft"])
        elif p["pricing_basis"] == "sqft":
            e["price"] = 450 if "Door" in p["name"] or "Window" in p["name"] else 70
        else:
            e["price"] = 1000
        payload.append(e)
    cl.call("put", "/api/admin/price-list", {"products": payload})

    # ---- staff
    users = {u["username"] for u in cl.call("get", "/api/admin/users")["users"]}
    if "ravi" not in users:
        cl.call("post", "/api/admin/users", {"username": "ravi", "full_name": "Ravi Kumar", "password": DEMO_PASSWORD,
                                             "phone": "9000011111", "perm_discount": True, "max_discount_pct": 5,
                                             "perm_view_reports": False})
    if "priya" not in users:
        cl.call("post", "/api/admin/users", {"username": "priya", "full_name": "Priya S", "password": DEMO_PASSWORD,
                                             "perm_view_all_customers": False, "perm_discount": False})

    # ---- customers (fictional)
    custs = [
        {"name": "Arun Builders", "phone": "9000000001", "address": "21, Sathy Road, Ganapathy", "city": "Coimbatore",
         "state": "Tamil Nadu"},
        {"name": "Meena Interiors", "phone": "9000000002", "address": "8, Race Course Road", "city": "Coimbatore",
         "state": "Tamil Nadu"},
        {"name": "Kerala Home Decor", "phone": "9000000003", "address": "MG Road, Palakkad", "city": "Palakkad",
         "state": "Kerala"},
        {"name": "Senthil Kumar", "phone": "9000000004", "address": "4/112, Thudiyalur", "city": "Coimbatore",
         "state": "Tamil Nadu"},
        {"name": "Divya Constructions", "phone": "9000000005", "address": "Avinashi Road, Tiruppur",
         "city": "Tiruppur", "state": "Tamil Nadu"},
    ]
    existing = {c["phone"]: c for c in cl.call("get", "/api/customers?size=100")["items"]}
    ids = []
    for c in custs:
        ids.append(existing[c["phone"]]["id"] if c["phone"] in existing else
                   cl.call("post", "/api/customers", c)["customer"]["id"])

    cat = cl.call("get", "/api/catalog")["products"]
    P = {p["name"]: p for p in cat}

    def item(name, qty, variant=None, **kw):
        p = P[name]
        it = {"product_id": p["id"], "qty": qty}
        if variant:
            it["variant_id"] = next(v["id"] for v in p["variants"] if v["name"] == variant)
        it.update(kw)
        return it

    today = now().date()
    plans = [
        (ids[0], [item("Commercial Plywood", 20, "18 mm", length=8, width=4, specs={"Brand": "Centuryply"}),
                  item("Flush Door", 6, "32 mm", length=7, width=3),
                  item("Transportation", 1, rate=800)], 0, True, 0.5),
        (ids[1], [item("Prelam MDF Board", 12, "18 mm", length=8, width=4, specs={"Finish": "Wood grain"}),
                  item("Decorative Laminate", 10, "1 mm", specs={"Brand": "Merino"}),
                  item("Loading / Unloading", 1, rate=300)], 5, True, 1.0),
        (ids[2], [item("UPVC Window", 4, "Casement", length=4, width=4, specs={"Glass": "Toughened"}),
                  item("Installation", 4, rate=600)], 0, True, 0.0),
        (ids[3], [item("Burma Teak", 4, length=10, width=6, thickness=4, specs={"Grade": "Premium"}),
                  item("Timber Cutting", 4, length=10, width=6, thickness=4, rate=40)], 0, False, 0),
        (ids[4], [item("Waterproof Plywood", 30, "18 mm", length=8, width=4),
                  item("WPC Door Frame", 10, "4 x 2 in", length=7),
                  item("Transportation", 1, rate=1200)], 0, True, 0.3),
    ]
    for n, (cid, items, disc, convert, paid_frac) in enumerate(plans):
        d = (today - timedelta(days=12 - n * 2)).isoformat()
        est = cl.call("post", "/api/estimates", {"customer_id": cid, "items": items, "estimate_date": d,
                                                 "discount_type": "percent" if disc else "none",
                                                 "discount_value": disc, "client_token": f"demo-{n}"})["estimate"]
        if convert and est["status"] == "open":
            pay = round(est["grand_total"] * paid_frac, 0)
            cl.call("post", f"/api/estimates/{est['id']}/convert", {"invoice_date": d, "purchase_date": d,
                                                                    "payment_method": "UPI" if pay else "Credit",
                                                                    "payment_amount": pay})
    print("Demo data loaded.  Logins:  admin / Admin@123   ·   ravi / Employee@123   ·   priya / Employee@123")
    print("NOTE: all prices in the demo are SAMPLE values, not Shankar Timber Mart prices.")
