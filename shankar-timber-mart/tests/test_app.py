"""End-to-end API tests: GST maths, RBAC, workflows, validation, security, PDFs, reports."""
import os
import sys
from decimal import Decimal

import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app  # noqa: E402
from app.calc import apportion, compute, measure_for  # noqa: E402
from app.util import amount_in_words, gstin_checksum_char, inr, normalize_gstin, ApiError  # noqa: E402


class Client:
    def __init__(self, app):
        self.c = app.test_client()
        self.tok = self.c.get("/api/auth/csrf").get_json()["csrf"]

    def login(self, u, p):
        r = self.c.post("/api/auth/login", json={"username": u, "password": p})
        if r.status_code == 200:
            self.tok = r.get_json()["csrf"]
        return r

    def req(self, method, url, data=None, csrf=True):
        h = {"X-CSRF-Token": self.tok} if csrf else {}
        return getattr(self.c, method)(url, json=data, headers=h)

    def get(self, url):
        return self.c.get(url)

    def ok(self, method, url, data=None):
        r = self.req(method, url, data)
        assert r.status_code in (200, 201), (url, r.status_code, r.get_json())
        return r.get_json()


@pytest.fixture()
def app(tmp_path, monkeypatch):
    monkeypatch.setenv("INSTANCE_DIR", str(tmp_path))
    monkeypatch.delenv("DATABASE_PATH", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    return create_app({"TESTING": True})


@pytest.fixture()
def admin(app):
    c = Client(app)
    assert c.login("admin", "Admin@123").status_code == 200
    return c


def make_employee(admin, app, username="emp1", **perms):
    data = {"username": username, "full_name": "Emp " + username, "password": "Employee@123"}
    data.update(perms)
    admin.ok("post", "/api/admin/users", data)
    c = Client(app)
    assert c.login(username, "Employee@123").status_code == 200
    return c


def product(admin, name):
    return next(p for p in admin.ok("get", "/api/catalog?all=1")["products"] if p["name"] == name)


def set_prices(admin):
    ply = product(admin, "Commercial Plywood")
    v = {x["name"]: x["id"] for x in ply["variants"]}
    flush = product(admin, "Flush Door")
    transport = product(admin, "Transportation")
    teak = product(admin, "Burma Teak")
    admin.ok("put", "/api/admin/price-list", {"products": [
        {"product_id": ply["id"], "price": 80, "variants": [{"id": v["18 mm"], "price": 88}, {"id": v["12 mm"], "price": 64}]},
        {"product_id": flush["id"], "price": 210},
        {"product_id": transport["id"], "price_mode": "range", "price": 600, "min_price": 300, "max_price": 3000},
        {"product_id": teak["id"], "price": 4800},
    ]})
    return {"ply": ply["id"], "ply18": v["18 mm"], "ply12": v["12 mm"], "flush": flush["id"],
            "flush32": next(x["id"] for x in flush["variants"] if x["name"] == "32 mm"),
            "transport": transport["id"], "teak": teak["id"]}


def new_customer(c, phone="9876543210", state="Tamil Nadu", **kw):
    data = {"name": "Test Customer", "phone": phone, "state": state, "address": "1 Test Street"}
    data.update(kw)
    return c.ok("post", "/api/customers", data)["customer"]


# ------------------------------------------------------------------ pure calculation tests
def L(gross, rate):
    return {"gross": Decimal(str(gross)), "gst_rate": Decimal(str(rate)), "pricing_basis": "unit", "unit": "nos"}


def test_measures():
    assert measure_for("unit", 3) == Decimal("3.000")
    assert measure_for("sqft", 10, 8, 4) == Decimal("320.000")
    # timber: 10 ft x 6 in x 4 in / 144 = 1.6667 cft per piece
    assert measure_for("cft", 3, 10, 6, 4) == Decimal("5.000")
    assert measure_for("rft", 20, 7) == Decimal("140.000")


def test_gst_intra_split():
    lines, t = compute([L(1000, 18)], supply_type="intra")
    assert t["cgst"] == Decimal("90.00") and t["sgst"] == Decimal("90.00") and t["igst"] == 0
    assert t["grand_total"] == Decimal("1180.00")


def test_gst_inter_igst():
    lines, t = compute([L(1000, 18)], supply_type="inter")
    assert t["igst"] == Decimal("180.00") and t["cgst"] == 0 and t["sgst"] == 0


def test_mixed_rates_and_discount_apportion():
    lines, t = compute([L(1000, 18), L(500, 5), L(333.33, 12)], "percent", 10, "intra")
    assert t["subtotal"] == Decimal("1833.33")
    assert t["discount_amount"] == Decimal("183.33")
    assert sum(l["discount"] for l in lines) == t["discount_amount"]
    assert t["taxable_amount"] == t["subtotal"] - t["discount_amount"]
    # each line taxed at its own rate on its discounted value
    for l in lines:
        half = (l["taxable"] * l["gst_rate"] / 2 / 100).quantize(Decimal("0.01"))
        assert l["cgst"] == half == l["sgst"]
    assert t["grand_total"] == t["grand_total"].quantize(Decimal("1"))
    assert abs(t["round_off"]) <= Decimal("0.50")


def test_amount_discount_cannot_exceed_subtotal():
    with pytest.raises(ApiError):
        compute([L(100, 18)], "amount", 101, "intra")


def test_apportion_exact():
    parts = apportion(Decimal("100.00"), [Decimal(1), Decimal(1), Decimal(1)])
    assert sum(parts) == Decimal("100.00")


def test_round_off_half_up():
    lines, t = compute([L("100.42", 0)], supply_type="intra")
    assert t["grand_total"] == Decimal("100.00") and t["round_off"] == Decimal("-0.42")
    lines, t = compute([L("100.50", 0)], supply_type="intra")
    assert t["grand_total"] == Decimal("101.00")


def test_words_and_format():
    assert amount_in_words(123456.5) == "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Fifty Paise Only"
    assert inr(12345678.9) == "1,23,45,678.90"


def test_gstin_validation():
    base = "33AAACS1234K1Z"
    valid = base + gstin_checksum_char(base)
    assert normalize_gstin(valid.lower()) == valid
    bad = base + ("A" if valid[-1] != "A" else "B")
    with pytest.raises(ApiError):
        normalize_gstin(bad)
    with pytest.raises(ApiError):
        normalize_gstin("33ABC")


# ------------------------------------------------------------------ auth & security
def test_login_logout_and_csrf(app):
    c = Client(app)
    assert c.get("/api/customers").status_code == 401
    r = c.login("admin", "wrong-pass1")
    assert r.status_code == 401
    assert c.login("admin", "Admin@123").status_code == 200
    # mutating request without CSRF token is rejected
    r = c.req("post", "/api/customers", {"name": "X Y", "phone": "9876543210"}, csrf=False)
    assert r.status_code == 403
    # non-JSON body is rejected
    r = c.c.post("/api/customers", data={"name": "x"}, headers={"X-CSRF-Token": c.tok})
    assert r.status_code == 415
    c.ok("post", "/api/auth/logout")
    assert c.get("/api/customers").status_code == 401


def test_login_lockout_off_by_default(app):
    c = Client(app)
    for _ in range(6):
        assert c.login("admin", "bad-password1").status_code == 401
    assert c.login("admin", "Admin@123").status_code == 200  # no waiting after wrong passwords


def test_login_lockout_when_enabled(app, monkeypatch):
    monkeypatch.setenv("LOGIN_LOCKOUT", "1")
    c = Client(app)
    for _ in range(5):
        assert c.login("admin", "bad-password1").status_code == 401
    assert c.login("admin", "Admin@123").status_code == 429


def test_employee_cannot_use_admin_apis(admin, app):
    ids = set_prices(admin)
    emp = make_employee(admin, app)
    for method, url, data in [
        ("get", "/api/admin/users", None), ("post", "/api/admin/users", {"username": "x"}),
        ("put", "/api/admin/price-list", {"products": [{"product_id": ids["ply"], "price": 1}]}),
        ("put", f"/api/admin/products/{ids['ply']}", {"name": "x"}), ("get", "/api/admin/settings", None),
        ("put", "/api/admin/settings", {"company_name": "x"}), ("get", "/api/admin/audit", None),
        ("get", "/api/admin/backup", None), ("get", "/api/admin/export/customers", None),
        ("delete", f"/api/admin/products/{ids['ply']}", None),
    ]:
        r = emp.req(method, url, data)
        assert r.status_code == 403, (url, r.status_code)
    # price unchanged
    assert product(admin, "Commercial Plywood")["price"] == 80


def test_employee_cannot_delete_anything(admin, app):
    ids = set_prices(admin)
    emp = make_employee(admin, app)
    cust = new_customer(emp)
    est = emp.ok("post", "/api/estimates", {"customer_id": cust["id"], "items": [
        {"product_id": ids["flush"], "variant_id": ids["flush32"], "qty": 1, "length": 7, "width": 3}]})["estimate"]
    assert emp.req("delete", f"/api/customers/{cust['id']}").status_code == 403
    assert emp.req("delete", f"/api/estimates/{est['id']}").status_code == 403
    inv = emp.ok("post", f"/api/estimates/{est['id']}/convert", {})["invoice"]
    assert emp.req("post", f"/api/invoices/{inv['id']}/cancel", {"reason": "x"}).status_code == 403


def test_deactivated_user_logged_out_immediately(admin, app):
    emp = make_employee(admin, app)
    assert emp.get("/api/customers").status_code == 200
    uid = next(u["id"] for u in admin.ok("get", "/api/admin/users")["users"] if u["username"] == "emp1")
    admin.ok("put", f"/api/admin/users/{uid}", {"full_name": "Emp emp1", "is_active": False})
    assert emp.get("/api/customers").status_code == 401
    assert Client(app).login("emp1", "Employee@123").status_code == 403


# ------------------------------------------------------------------ pricing rules
def test_fixed_price_enforced_for_employee(admin, app):
    ids = set_prices(admin)
    emp = make_employee(admin, app)
    cust = new_customer(emp)
    r = emp.ok("post", "/api/calc", {"customer_id": cust["id"], "items": [
        {"product_id": ids["ply"], "variant_id": ids["ply18"], "qty": 10, "length": 8, "width": 4, "rate": 1}]})
    line = r["items"][0]
    assert line["rate"] == 88 and line["measure"] == 320 and line["gross"] == 28160
    assert r["totals"]["cgst"] == 2534.4 and r["totals"]["grand_total"] == 33229


def test_range_price_enforced(admin, app):
    ids = set_prices(admin)
    emp = make_employee(admin, app)
    cust = new_customer(emp)
    base = {"customer_id": cust["id"]}
    r = emp.req("post", "/api/calc", {**base, "items": [{"product_id": ids["transport"], "qty": 1, "rate": 5000}]})
    assert r.status_code == 400 and r.get_json()["code"] == "rate_out_of_range"
    r = emp.ok("post", "/api/calc", {**base, "items": [{"product_id": ids["transport"], "qty": 1, "rate": 900}]})
    assert r["items"][0]["rate"] == 900
    r = emp.ok("post", "/api/calc", {**base, "items": [{"product_id": ids["transport"], "qty": 1}]})
    assert r["items"][0]["rate"] == 600  # default price


def test_price_not_set_blocks_employee_but_admin_can_enter_rate(admin, app):
    set_prices(admin)
    emp = make_employee(admin, app)
    cust = new_customer(emp)
    mdf = product(admin, "Plain MDF Board")
    item = {"product_id": mdf["id"], "variant_id": mdf["variants"][0]["id"], "qty": 1, "length": 8, "width": 4}
    r = emp.req("post", "/api/calc", {"customer_id": cust["id"], "items": [item]})
    assert r.status_code == 400 and r.get_json()["code"] == "price_not_set"
    r = admin.ok("post", "/api/calc", {"customer_id": cust["id"], "items": [{**item, "rate": 30}]})
    assert r["items"][0]["gross"] == 960


def test_variant_required_and_dimensions_validated(admin):
    ids = set_prices(admin)
    cust = new_customer(admin)
    r = admin.req("post", "/api/calc", {"customer_id": cust["id"], "items": [{"product_id": ids["ply"], "qty": 1,
                                                                              "length": 8, "width": 4}]})
    assert r.status_code == 400 and "type/thickness" in r.get_json()["error"]
    r = admin.req("post", "/api/calc", {"customer_id": cust["id"], "items": [
        {"product_id": ids["ply"], "variant_id": ids["ply18"], "qty": 1, "length": 8}]})
    assert r.status_code == 400 and r.get_json()["field"] == "items.1.width"
    r = admin.req("post", "/api/calc", {"customer_id": cust["id"], "items": [
        {"product_id": ids["ply"], "variant_id": ids["ply18"], "qty": -2, "length": 8, "width": 4}]})
    assert r.status_code == 400


def test_timber_cft(admin):
    ids = set_prices(admin)
    cust = new_customer(admin)
    r = admin.ok("post", "/api/calc", {"customer_id": cust["id"], "items": [
        {"product_id": ids["teak"], "qty": 3, "length": 10, "width": 6, "thickness": 4}]})
    assert r["items"][0]["measure"] == 5.0 and r["items"][0]["gross"] == 24000


def test_discount_permission(admin, app):
    ids = set_prices(admin)
    emp = make_employee(admin, app, perm_discount=True, max_discount_pct=5)
    emp2 = make_employee(admin, app, username="emp2")
    cust = new_customer(emp)
    item = [{"product_id": ids["flush"], "variant_id": ids["flush32"], "qty": 2, "length": 7, "width": 3}]
    assert emp.req("post", "/api/calc", {"customer_id": cust["id"], "items": item, "discount_type": "percent",
                                         "discount_value": 6}).status_code == 403
    assert emp.req("post", "/api/calc", {"customer_id": cust["id"], "items": item, "discount_type": "percent",
                                         "discount_value": 5}).status_code == 200
    assert emp2.req("post", "/api/calc", {"customer_id": cust["id"], "items": item, "discount_type": "amount",
                                          "discount_value": 10}).status_code == 403


def test_inter_state_customer_gets_igst(admin):
    ids = set_prices(admin)
    cust = new_customer(admin, state="Kerala")
    r = admin.ok("post", "/api/calc", {"customer_id": cust["id"], "items": [
        {"product_id": ids["flush"], "variant_id": ids["flush32"], "qty": 1, "length": 7, "width": 3}]})
    assert r["supply_type"] == "inter" and r["totals"]["igst"] == 793.8 and r["totals"]["cgst"] == 0


def test_price_preview_before_the_customer_is_saved(admin):
    """The New Estimate portal prices the chosen product before the new customer is saved."""
    ids = set_prices(admin)
    item = {"product_id": ids["flush"], "variant_id": ids["flush32"], "qty": 1, "length": 7, "width": 3}
    r = admin.ok("post", "/api/calc", {"items": [item], "place_state": "Tamil Nadu"})
    assert r["supply_type"] == "intra" and r["totals"]["cgst"] == r["totals"]["sgst"] > 0
    r = admin.ok("post", "/api/calc", {"items": [item], "place_state": "Kerala"})
    assert r["supply_type"] == "inter" and r["totals"]["igst"] == 793.8
    r = admin.ok("post", "/api/calc", {"items": [item]})  # no state given: the shop's own state
    assert r["supply_type"] == "intra"
    # saving an estimate still needs a real customer
    r = admin.req("post", "/api/estimates", {"items": [item]})
    assert r.status_code == 400 and r.get_json()["field"] == "customer_id"


# ------------------------------------------------------------------ customers
def test_customer_duplicates_and_ids(admin):
    c1 = new_customer(admin)
    assert c1["code"] == "STM-C-00001"
    r = admin.req("post", "/api/customers", {"name": "Other", "phone": "+91 98765 43210"})
    assert r.status_code == 409 and r.get_json()["code"] == "duplicate_customer"
    c2 = new_customer(admin, phone="9876500000")
    assert c2["code"] == "STM-C-00002"
    assert admin.req("post", "/api/customers", {"name": "No Phone"}).status_code == 400
    assert admin.req("post", "/api/customers", {"name": "Bad", "phone": "12345"}).status_code == 400


def test_gstin_sets_state(admin):
    base = "32AAACS1234K1Z"
    g = base + gstin_checksum_char(base)
    c = new_customer(admin, gstin=g, state="Tamil Nadu")
    assert c["state"] == "Kerala" and c["state_code"] == "32"


def test_customer_requirement_saved_edited_and_exported(admin):
    req = {"req_product_type": "Plywood & MDF", "req_product": "Commercial Plywood", "req_size": "8 x 4 ft",
           "req_colour": "Teak"}
    c = new_customer(admin, **req)
    for k, v in req.items():
        assert c[k] == v
    got = admin.get(f"/api/customers/{c['id']}").get_json()["customer"]
    assert got["req_product"] == "Commercial Plywood"
    upd = admin.ok("put", f"/api/customers/{c['id']}", {**got, "req_colour": "White", "req_size": ""})["customer"]
    assert upd["req_colour"] == "White" and upd["req_size"] == ""
    # optional: a customer without a requirement is still fine
    assert new_customer(admin, phone="9876500001")["req_product_type"] == ""
    r = admin.req("post", "/api/customers", {"name": "Long", "phone": "9876500002", "req_size": "x" * 61})
    assert r.status_code == 400 and r.get_json()["field"] == "req_size"
    csv = admin.get("/api/admin/export/customers").get_data(as_text=True)
    assert "req_product" in csv.splitlines()[0] and "Commercial Plywood" in csv


def test_phone_numbers_accept_only_numbers(admin, app):
    # letters are refused everywhere a phone number is saved
    r = admin.req("post", "/api/customers", {"name": "Letters", "phone": "98765abc10"})
    assert r.status_code == 400 and r.get_json()["field"] == "phone"
    r = admin.req("post", "/api/customers", {"name": "Letters", "phone": "9876543210", "whatsapp": "nine876543210"})
    assert r.status_code == 400 and r.get_json()["field"] == "whatsapp"
    # separators people type or paste are fine
    assert new_customer(admin, phone="+91 98765-43210")["phone"] == "9876543210"
    r = admin.req("post", "/api/admin/users", {"username": "emp9", "full_name": "Emp Nine", "password": "Strong@Pass123",
                                                "role": "employee", "phone": "phone 98765"})
    assert r.status_code == 400 and r.get_json()["field"] == "phone"
    r = admin.req("put", "/api/admin/settings", {"phones": "98422 12578, call me"})
    assert r.status_code == 400 and r.get_json()["field"] == "phones"
    s = admin.ok("put", "/api/admin/settings", {"phones": "98422 12578 ,98422 12576,"})["settings"]
    assert s["phones"] == "98422 12578, 98422 12576"


def test_customer_can_ask_for_several_products(admin):
    import json
    items = [{"req_product_type": "Plywood & MDF", "req_product": "Commercial Plywood", "req_size": "8 x 4 ft", "req_colour": "Teak"},
             {"req_product_type": "Doors", "req_product": "Flush Door", "req_size": "7 x 3 ft", "req_colour": ""},
             {"req_product_type": "Doors", "req_product": "", "req_size": "", "req_colour": ""}]
    c = new_customer(admin, req_items=json.dumps(items))
    saved = json.loads(c["req_items"])
    assert [x["req_product"] for x in saved] == ["Commercial Plywood", "Flush Door", ""]
    assert c["req_product"] == "Commercial Plywood" and c["req_size"] == "8 x 4 ft"  # single fields = first product
    # the form sends the list itself; removing all products clears everything
    upd = admin.ok("put", f"/api/customers/{c['id']}", {**c, "req_items": [], "req_product_type": "", "req_product": "",
                                                      "req_size": "", "req_colour": ""})["customer"]
    assert upd["req_items"] == "" and upd["req_product"] == ""
    # an older client sending only the single fields still works
    c2 = new_customer(admin, phone="9876500011", req_product="Flush Door", req_product_type="Doors")
    assert json.loads(c2["req_items"]) == [{"req_product_type": "Doors", "req_product": "Flush Door", "req_size": "", "req_colour": ""}]
    # a new list always wins over stale single fields sent with it
    c3 = new_customer(admin, phone="9876500014", req_items=[items[0]])
    upd = admin.ok("put", f"/api/customers/{c3['id']}", {**c3, "req_items": [items[1], items[2]]})["customer"]
    assert [x["req_product"] for x in json.loads(upd["req_items"])] == ["Flush Door", ""]
    upd = admin.ok("put", f"/api/customers/{c3['id']}", {**upd, "req_items": [items[0]], "req_product": "", "req_product_type": ""})["customer"]
    assert [x["req_product"] for x in json.loads(upd["req_items"])] == ["Commercial Plywood"]
    r = admin.req("post", "/api/customers", {"name": "Bad", "phone": "9876500012", "req_items": "not json"})
    assert r.status_code == 400 and r.get_json()["field"] == "req_items"
    r = admin.req("post", "/api/customers", {"name": "Many", "phone": "9876500013", "req_items": [items[0]] * 31})
    assert r.status_code == 400 and r.get_json()["field"] == "req_items"


def test_voice_learns_corrections_for_the_whole_shop(admin, app):
    r = admin.ok("post", "/api/voice/learn", {"kind": "city", "heard": "Madras!", "value": "Madurai", "lang": "en-IN"})
    assert r["learned"] is True
    admin.ok("post", "/api/voice/learn", {"kind": "city", "heard": "madras", "value": "Madurai"})  # said again: counts up
    admin.ok("post", "/api/voice/learn", {"kind": "req_product", "heard": "பிளைவுட்", "value": "Commercial Plywood", "lang": "ta-IN"})
    assert admin.ok("post", "/api/voice/learn", {"kind": "city", "heard": "Salem", "value": "salem"})["learned"] is False
    assert admin.req("post", "/api/voice/learn", {"kind": "password", "heard": "x", "value": "y"}).status_code == 400
    new_customer(admin, phone="9876500031", city="Madurai")
    emp = make_employee(admin, app, "voiceemp")
    m = emp.ok("get", "/api/voice/memory")  # staff use what anyone in the shop taught it
    got = {(x["kind"], x["heard"]): (x["value"], x["uses"]) for x in m["items"]}
    assert got[("city", "madras")] == ("Madurai", 2) and got[("req_product", "பிளைவுட்")][0] == "Commercial Plywood"
    assert "Madurai" in m["vocabulary"]["city"] and m["learned"] == 2
    assert emp.req("delete", "/api/voice/memory").status_code == 403  # only the admin can wipe it
    assert admin.ok("delete", "/api/voice/memory")["forgotten"] == 2


def test_migration_adds_requirement_columns(tmp_path):
    import sqlite3
    from app import migrate
    conn = sqlite3.connect(tmp_path / "old.db")
    conn.execute("CREATE TABLE products (id INTEGER PRIMARY KEY, model_no TEXT)")
    conn.execute("CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT)")
    conn.execute("INSERT INTO customers(name) VALUES ('Old customer')")
    migrate(conn)
    migrate(conn)  # safe to run twice
    cols = {r[1] for r in conn.execute("PRAGMA table_info(customers)")}
    assert {"req_product_type", "req_product", "req_size", "req_colour", "req_items"} <= cols
    assert conn.execute("SELECT name FROM customers").fetchone()[0] == "Old customer"


def test_customer_visibility_scope(admin, app):
    emp_all = make_employee(admin, app, username="seeall")
    emp_own = make_employee(admin, app, username="ownonly", perm_view_all_customers=False)
    c1 = new_customer(emp_all, phone="9000000001")
    c2 = new_customer(emp_own, phone="9000000002")
    listed = {c["id"] for c in emp_own.ok("get", "/api/customers")["items"]}
    assert c2["id"] in listed and c1["id"] not in listed
    assert emp_own.get(f"/api/customers/{c1['id']}").status_code == 404
    # exact phone lookup still lets staff find the customer instead of duplicating
    assert emp_own.ok("get", "/api/customers/lookup?phone=9000000001")["customer"]["id"] == c1["id"]
    assert len(emp_all.ok("get", "/api/customers")["items"]) == 2


def test_soft_delete_and_restore_customer(admin):
    c = new_customer(admin)
    admin.ok("delete", f"/api/customers/{c['id']}")
    assert all(x["id"] != c["id"] for x in admin.ok("get", "/api/customers")["items"])
    assert any(x["id"] == c["id"] for x in admin.ok("get", "/api/admin/trash")["customers"])
    admin.ok("post", f"/api/customers/{c['id']}/restore")
    assert any(x["id"] == c["id"] for x in admin.ok("get", "/api/customers")["items"])


# ------------------------------------------------------------------ full workflow
def test_estimate_invoice_payment_flow(admin, app):
    ids = set_prices(admin)
    emp = make_employee(admin, app)
    cust = new_customer(emp)
    items = [{"product_id": ids["ply"], "variant_id": ids["ply18"], "qty": 10, "length": 8, "width": 4,
              "specs": {"Brand": "Centuryply"}, "notes": "cut to size"},
             {"product_id": ids["transport"], "qty": 1, "rate": 800}]
    est = emp.ok("post", "/api/estimates", {"customer_id": cust["id"], "items": items, "client_token": "tok-1"})
    est = est["estimate"]
    assert est["number"].startswith("EST/") and est["number"].endswith("/0001")
    assert est["grand_total"] == 34173  # (28160 + 800) * 1.18 = 34172.8 -> 34173
    assert est["round_off"] == 0.2
    # double tap returns the same estimate
    again = emp.ok("post", "/api/estimates", {"customer_id": cust["id"], "items": items, "client_token": "tok-1"})
    assert again["estimate"]["id"] == est["id"] and again.get("duplicate")
    # advance on estimate
    est = emp.ok("post", f"/api/estimates/{est['id']}/payments", {"amount": 5000, "method": "Cash"})["estimate"]
    assert est["advance_paid"] == 5000 and est["balance"] == 29173
    # overpayment blocked
    assert emp.req("post", f"/api/estimates/{est['id']}/payments", {"amount": 40000, "method": "Cash"}).status_code == 400
    # edit keeps working while open
    items[0]["qty"] = 11
    est = emp.ok("put", f"/api/estimates/{est['id']}", {"customer_id": cust["id"], "items": items})["estimate"]
    assert est["grand_total"] == 37496  # (30976 + 800) * 1.18 = 37495.68
    # convert with an extra payment
    inv = emp.ok("post", f"/api/estimates/{est['id']}/convert", {"payment_method": "UPI", "payment_amount": 10000,
                                                                 "payment_reference": "UPI123"})["invoice"]
    assert inv["number"].startswith("INV/") and inv["grand_total"] == 37496
    assert inv["amount_paid"] == 15000 and inv["balance"] == 22496 and inv["status"] == "partial"
    assert len(inv["items"]) == 2 and inv["items"][0]["specs"]["Brand"] == "Centuryply"
    # converted estimate is locked and cannot be converted twice
    assert emp.req("put", f"/api/estimates/{est['id']}", {"customer_id": cust["id"], "items": items}).status_code == 409
    dup = emp.ok("post", f"/api/estimates/{est['id']}/convert", {})
    assert dup["invoice"]["id"] == inv["id"] and dup.get("duplicate")
    # pay the rest
    assert emp.req("post", f"/api/invoices/{inv['id']}/payments", {"amount": 30000, "method": "Cash"}).status_code == 400
    inv = emp.ok("post", f"/api/invoices/{inv['id']}/payments", {"amount": 22496, "method": "Cheque",
                                                                 "reference": "CHQ 445"})["invoice"]
    assert inv["status"] == "paid" and inv["balance"] == 0
    assert emp.req("post", f"/api/invoices/{inv['id']}/payments", {"amount": 1, "method": "Cash"}).status_code == 409
    # admin voids a receipt -> back to partial; cancelling requires voiding all
    pid = inv["payments"][-1]["id"]
    admin.ok("post", f"/api/payments/{pid}/void", {"reason": "cheque bounced"})
    inv = admin.ok("get", f"/api/invoices/{inv['id']}")["invoice"]
    assert inv["status"] == "partial" and inv["balance"] == 22496
    assert admin.req("post", f"/api/invoices/{inv['id']}/cancel", {"reason": "x"}).status_code == 409
    # customer history
    c = emp.ok("get", f"/api/customers/{cust['id']}")["customer"]
    assert c["summary"]["billed"] == 37496 and c["summary"]["balance"] == 22496
    assert len(c["products"]) == 2 and len(c["payments"]) == 3
    # PDFs
    for kind, did in (("estimate", est["id"]), ("invoice", inv["id"]), ("receipt", pid)):
        r = emp.get(f"/api/pdf/{kind}/{did}")
        assert r.status_code == 200 and r.data[:4] == b"%PDF", kind
    # audit trail recorded the billing actions
    actions = {a["action"] for a in admin.ok("get", "/api/admin/audit?size=200")["items"]}
    assert {"estimate_create", "invoice_create", "payment_create", "payment_void", "price_change"} <= actions


def test_cancel_estimate_rules(admin, app):
    ids = set_prices(admin)
    emp = make_employee(admin, app)
    other = make_employee(admin, app, username="emp2")
    cust = new_customer(emp)
    est = emp.ok("post", "/api/estimates", {"customer_id": cust["id"], "items": [
        {"product_id": ids["transport"], "qty": 1}]})["estimate"]
    assert other.req("post", f"/api/estimates/{est['id']}/cancel", {}).status_code == 403
    est = emp.ok("post", f"/api/estimates/{est['id']}/cancel", {"reason": "customer changed mind"})["estimate"]
    assert est["status"] == "cancelled"
    assert emp.req("post", f"/api/estimates/{est['id']}/convert", {}).status_code == 409


def test_expired_estimate_needs_refresh_for_employee(admin, app):
    ids = set_prices(admin)
    emp = make_employee(admin, app)
    cust = new_customer(emp)
    est = emp.ok("post", "/api/estimates", {"customer_id": cust["id"], "estimate_date": "2026-01-01",
                                            "valid_until": "2026-01-10",
                                            "items": [{"product_id": ids["transport"], "qty": 1}]})["estimate"]
    r = emp.req("post", f"/api/estimates/{est['id']}/convert", {})
    assert r.status_code == 409 and r.get_json()["code"] == "expired"


def test_admin_product_crud_and_audit(admin):
    cats = admin.ok("get", "/api/catalog?all=1")["categories"]
    cid = cats[0]["id"]
    p = admin.ok("post", "/api/admin/products", {"category_id": cid, "name": "Test Wood", "unit": "pcs",
                                                 "pricing_basis": "cft", "price_mode": "range", "price": 100,
                                                 "min_price": 90, "max_price": 120, "gst_rate": 18, "hsn": "4407",
                                                 "variants": [{"name": "Grade A", "price": 110}],
                                                 "options": {"Finish": ["Raw", "Polished"]}})["product"]
    assert p["variants"][0]["name"] == "Grade A" and p["options"]["Finish"] == ["Raw", "Polished"]
    r = admin.req("put", f"/api/admin/products/{p['id']}", {**p, "category_id": cid, "min_price": 130})
    assert r.status_code == 400  # min > max
    r = admin.req("put", f"/api/admin/products/{p['id']}", {"category_id": cid, "name": "Test Wood", "gst_rate": 7})
    assert r.status_code == 400
    admin.ok("put", f"/api/admin/products/{p['id']}", {"category_id": cid, "name": "Test Wood", "unit": "pcs",
                                                       "pricing_basis": "cft", "price_mode": "fixed", "price": 150,
                                                       "gst_rate": 18, "variants": [{"id": p["variants"][0]["id"],
                                                                                     "name": "Grade A", "price": 160}]})
    log = admin.ok("get", "/api/admin/audit?action=price_change")["items"]
    assert log and "price" in log[0]["details"]
    assert admin.ok("delete", f"/api/admin/products/{p['id']}")["deleted"] is True


def test_settings_validation(admin):
    s = admin.ok("get", "/api/admin/settings")["settings"]
    assert s["company_name"] == "SHANKAR TIMBER MART" and s["phones"] == "98422 12578, 98422 12576"
    assert admin.req("put", "/api/admin/settings", {**s, "gstin": "33BADGSTIN"}).status_code == 400
    base = "32AAACS1234K1Z"
    kerala = base + gstin_checksum_char(base)
    assert admin.req("put", "/api/admin/settings", {**s, "gstin": kerala}).status_code == 400  # state mismatch
    base = "33AAACS1234K1Z"
    tn = base + gstin_checksum_char(base)
    s2 = admin.ok("put", "/api/admin/settings", {**s, "gstin": tn, "invoice_prefix": "stm"})["settings"]
    assert s2["gstin"] == tn and s2["invoice_prefix"] == "STM"


def test_cannot_remove_last_admin(admin):
    me = next(u for u in admin.ok("get", "/api/admin/users")["users"] if u["username"] == "admin")
    r = admin.req("put", f"/api/admin/users/{me['id']}", {"full_name": "A", "role": "employee"})
    assert r.status_code == 409


def test_reports_dashboard_exports(admin, app):
    ids = set_prices(admin)
    cust = new_customer(admin)
    est = admin.ok("post", "/api/estimates", {"customer_id": cust["id"], "items": [
        {"product_id": ids["flush"], "variant_id": ids["flush32"], "qty": 2, "length": 7, "width": 3}]})["estimate"]
    admin.ok("post", f"/api/estimates/{est['id']}/convert", {"payment_amount": 1000, "payment_method": "Cash"})
    d = admin.ok("get", "/api/dashboard")
    assert d["estimates"]["total_all"] == 1 and d["estimates"]["conversion_rate"] == 100
    assert d["sales"]["sales"] == est["grand_total"] and d["collected"] == 1000
    assert d["top_products"][0]["name"] == "Flush Door"
    for name in ("sales", "gst", "hsn", "outstanding", "products", "employees", "payments", "estimates"):
        r = admin.ok("get", f"/api/reports/{name}")
        assert "rows" in r, name
        csv = admin.get(f"/api/reports/{name}?format=csv")
        assert csv.status_code == 200 and csv.mimetype == "text/csv"
    gst = admin.ok("get", "/api/reports/gst")
    assert gst["totals"]["cgst"] == gst["totals"]["sgst"] == round(8820 * 0.09, 2)
    for name in ("customers", "products", "estimates", "invoices", "invoice_items", "payments", "audit"):
        assert admin.get(f"/api/admin/export/{name}").status_code == 200
    b = admin.get("/api/admin/backup")
    if os.environ.get("DATABASE_URL"):  # online Postgres: backups are kept by the provider, not downloaded
        assert b.status_code == 400 and "Neon" in b.get_json()["error"]
    else:
        assert b.status_code == 200 and b.data[:15] == b"SQLite format 3"


def test_employee_dashboard_is_own_scope(admin, app):
    ids = set_prices(admin)
    emp = make_employee(admin, app)
    cust = new_customer(admin)
    admin.ok("post", "/api/estimates", {"customer_id": cust["id"], "items": [{"product_id": ids["transport"], "qty": 1}]})
    d = emp.ok("get", "/api/dashboard")
    assert d["estimates"]["total_all"] == 0 and d["scope_employee"] is not None


def test_assistant_parse(admin):
    r = admin.ok("post", "/api/assistant/parse", {
        "text": "customer Suresh phone 98422 12578 ten sheets eighteen mm waterproof plywood eight by four "
                "and transport 800 rupees, discount 5 percent"})
    assert r["customer"] == {"phone": "9842212578", "name": "Suresh"}
    ply, tr = r["items"]
    assert ply["name"] == "Waterproof Plywood" and ply["variant_name"] == "18 mm" and ply["qty"] == 10
    assert (ply["length"], ply["width"]) == (8, 4)
    assert tr["name"] == "Transportation" and tr["rate"] == 800
    assert r["discount"] == {"type": "percent", "value": 5.0}
    r = admin.ok("post", "/api/assistant/parse", {"text": "burma teak 10 feet 6 by 4 inch 3 pieces"})
    t = r["items"][0]
    assert (t["name"], t["qty"], t["length"], t["width"], t["thickness"]) == ("Burma Teak", 3, 10, 6, 4)


def _set_model(admin, name, model):
    p = product(admin, name)
    body = {**p, "model_no": model, "variants": p["variants"]}
    return admin.req("put", f"/api/admin/products/{p['id']}", body)


def test_product_model_number_unique(admin):
    assert _set_model(admin, "Flush Door", "fd-101").status_code == 200
    assert product(admin, "Flush Door")["model_no"] == "FD-101"
    # "FD 101" sounds the same as "FD-101" -> rejected for another product
    r = _set_model(admin, "Burma Teak", "FD 101")
    assert r.status_code == 409 and r.get_json()["field"] == "model_no"
    assert _set_model(admin, "Burma Teak", "BT@1").status_code == 400
    assert _set_model(admin, "Burma Teak", "").status_code == 200
    assert product(admin, "Burma Teak")["model_no"] is None


def test_assistant_model_number(admin):
    assert _set_model(admin, "Flush Door", "FD-101").status_code == 200
    assert _set_model(admin, "Burma Teak", "T7").status_code == 200
    r = admin.ok("post", "/api/assistant/parse", {"text": "five nos model number f d one zero one 7 by 3"})
    it = r["items"][0]
    assert (it["name"], it["model_no"], it["matched_by"], it["qty"]) == ("Flush Door", "FD-101", "model", 5)
    assert (it["length"], it["width"]) == (7, 3)
    # without the word "model", a letters+digits code is still recognised
    r = admin.ok("post", "/api/assistant/parse", {"text": "3 nos fd101, 10 sheets 18 mm commercial plywood"})
    assert [i["name"] for i in r["items"]] == ["Flush Door", "Commercial Plywood"]
    assert r["items"][0]["qty"] == 3 and r["items"][1]["qty"] == 10
    r = admin.ok("post", "/api/assistant/parse", {"text": "model t 7 10 feet 6 by 4 inch 2 pieces"})
    t = r["items"][0]
    assert (t["name"], t["qty"], t["length"], t["width"], t["thickness"]) == ("Burma Teak", 2, 10, 6, 4)
    r = admin.ok("post", "/api/assistant/parse", {"text": "model number zz 999"})
    assert not r["items"] and "ZZ 999" in r["unmatched"][0]


def test_assistant_customer_id_and_same_names(admin, app):
    a = new_customer(admin, phone="9000000001", name="Ravi")
    r = admin.ok("post", "/api/customers", {"name": "ravi", "phone": "9000000002"})
    b = r["customer"]
    assert b["code"] != a["code"] and r["same_name_count"] == 1  # same name -> its own new ID
    r = admin.ok("post", "/api/assistant/parse", {"text": "customer ID two, 5 nos flush door"})
    assert r["customer_match"]["id"] == b["id"] and r["items"][0]["name"] == "Flush Door"
    r = admin.ok("post", "/api/assistant/parse", {"text": "customer code s t m c 0 0 0 0 1 10 sheets plywood"})
    # "plywood" alone fits many products -> offered as a pick-list, each with the spoken quantity
    assert r["customer_match"]["id"] == a["id"] and not r["items"]
    assert len(r["product_matches"]) > 1 and all(p["qty"] == 10 for p in r["product_matches"])
    r = admin.ok("post", "/api/assistant/parse", {"text": "customer id 77"})
    assert r["customer_match"] is None and r["customer_id_not_found"] == "STM-C-00077"
    # name only -> both Ravis offered so the employee picks the right one
    r = admin.ok("post", "/api/assistant/parse", {"text": "customer ravi 5 nos flush door"})
    assert {x["id"] for x in r["customer_matches"]} == {a["id"], b["id"]}
    # phone given -> exact customer
    r = admin.ok("post", "/api/assistant/parse", {"text": "customer ravi phone 9000000002"})
    assert r["customer_match"]["id"] == b["id"] and not r["customer_matches"]
    # employees who only see their own customers are not shown others
    emp = make_employee(admin, app, username="own", perm_view_all_customers=False)
    r = emp.ok("post", "/api/assistant/parse", {"text": "customer id 1"})
    assert r["customer_match"] is None


def test_assistant_lists_customers_and_products_from_any_words(admin):
    j1 = new_customer(admin, phone="9000000011", name="James")
    j2 = new_customer(admin, phone="9000000012", name="James Kumar")
    new_customer(admin, phone="9000000013", name="Ravi")
    say = lambda t: admin.ok("post", "/api/assistant/parse", {"text": t})  # noqa: E731
    # just the name, no "customer" keyword -> every James is listed, nothing reported as "not understood"
    r = say("james")
    assert [x["id"] for x in r["customer_matches"]] == [j1["id"], j2["id"]] and not r["unmatched"]
    # speech-recognition spelling differences still find the customer
    assert {x["id"] for x in say("jems")["customer_matches"]} == {j1["id"], j2["id"]}
    # name + products in one sentence
    r = say("James 10 sheets 18 mm waterproof plywood 8 by 4")
    assert r["customer_matches"][0]["id"] == j1["id"]
    assert r["items"][0]["name"] == "Waterproof Plywood" and r["items"][0]["qty"] == 10
    # a vague product word lists every fitting product (with the spoken quantity) instead of guessing one
    r = say("5 doors")
    names = [p["name"] for p in r["product_matches"]]
    assert not r["items"] and {"Flush Door", "Veneer Door"} <= set(names)
    assert all(p["qty"] == 5 for p in r["product_matches"])
    assert say("door")["product_matches"]  # a bare unit word used to be dropped
    # unknown phone with a known name -> list shows the existing ones, new customer suggested
    r = say("customer ravi phone 9888888888")
    assert r["customer_prefer_new"] and r["customer_matches"][0]["name"] == "Ravi"
    r = say("hello")
    assert not r["customer_matches"] and not r["items"] and r["unmatched"] == ["hello"]


def test_numbering_resets_by_financial_year(admin):
    ids = set_prices(admin)
    cust = new_customer(admin)
    item = [{"product_id": ids["transport"], "qty": 1}]
    a = admin.ok("post", "/api/estimates", {"customer_id": cust["id"], "items": item, "estimate_date": "2026-03-31",
                                            "valid_until": "2026-04-30"})["estimate"]
    b = admin.ok("post", "/api/estimates", {"customer_id": cust["id"], "items": item, "estimate_date": "2026-04-01"})
    assert a["number"] == "EST/25-26/0001" and b["estimate"]["number"] == "EST/26-27/0001"


def test_spa_and_security_headers(app):
    c = app.test_client()
    r = c.get("/")
    assert r.status_code == 200 and b"<title>SHANKAR TIMBER MART</title>" in r.data and b'data-palette="teak"' in r.data
    assert "default-src 'self'" in r.headers["Content-Security-Policy"]
    assert c.get("/api/health").get_json()["ok"] is True
    assert c.get("/api/nope").status_code in (401, 404)


# ------------------------------------------------------------------ offline AI assistant
def _ask(c, text, ctx=None, **kw):
    body = {"text": text, "lang": kw.pop("lang", "en-IN"), "context": ctx or {}}
    body.update(kw)
    return c.ok("post", "/api/agent/ask", body)


def test_ai_assistant_understands_and_analyses(admin, app):
    ids = set_prices(admin)
    cust = new_customer(admin, name="Murugan Traders", phone="9876500041")
    items = [{"product_id": ids["ply"], "variant_id": ids["ply18"], "qty": 10, "length": 8, "width": 4}]
    est = admin.ok("post", "/api/estimates", {"customer_id": cust["id"], "items": items})["estimate"]
    inv = admin.ok("post", f"/api/estimates/{est['id']}/convert", {"payment_method": "UPI", "payment_amount": 10000})["invoice"]
    total, balance = inv["grand_total"], inv["balance"]
    from app.agent import inr

    d = _ask(admin, "today's sales")
    assert d["understood"]["intent"] == "sales" and inr(total) in d["reply"]["say"]
    d2 = _ask(admin, "and last month?", d["context"])  # follow-up keeps the question, changes the period
    assert d2["understood"]["intent"] == "sales" and d2["understood"]["period"] == "last month"
    d = _ask(admin, "who owes money?")
    assert d["understood"]["intent"] == "dues" and inr(balance) in d["reply"]["say"] and "Murugan Traders" in d["reply"]["say"]
    d = _ask(admin, "murugan balance")
    assert d["understood"]["customer"] == "Murugan Traders" and inr(balance) in d["reply"]["say"]
    assert any(a.get("wa") for a in d["reply"]["actions"])  # WhatsApp reminder button
    d = _ask(admin, "price of 18 mm commercial plywood")
    assert d["understood"]["product"] == "Commercial Plywood (18 mm)" and "₹88/sq.ft" in d["reply"]["say"]
    assert _ask(admin, "top products this month")["reply"]["say"].count("Commercial Plywood") >= 1
    assert _ask(admin, "how is my business this month?")["understood"]["intent"] == "analysis"
    assert _ask(admin, "what should I do today?")["understood"]["intent"] == "today"
    # Tamil and Tanglish
    d = _ask(admin, "இந்த மாசம் சேல்ஸ் எவ்வளவு", lang="ta-IN")
    assert d["understood"]["intent"] == "sales" and "விற்பனை" in d["reply"]["say"] and d["reply"]["speak_en"]
    assert _ask(admin, "யார் பாக்கி வைத்திருக்கிறார்கள்?")["understood"]["intent"] == "dues"
    assert _ask(admin, "baaki evlo")["understood"]["intent"] == "dues"
    assert _ask(admin, "பில் எப்படி போடுவது")["understood"]["intent"] == "guide"
    # bills by number, pages, guidance, the page on screen
    d = _ask(admin, "open bill 1")
    assert d["understood"]["intent"] == "doc" and d["reply"]["navigate"] == f"#/invoices/{inv['id']}"
    assert _ask(admin, "show unpaid bills")["reply"]["navigate"] == "#/invoices?status=due"
    assert _ask(admin, "how do I make a bill?")["reply"]["cards"][0]["type"] == "steps"
    d = _ask(admin, "is this bill paid?", page=f"#/invoices/{inv['id']}")
    assert d["understood"]["intent"] == "doc" and inv["number"] in d["reply"]["say"]
    # it never changes anything
    assert admin.ok("get", f"/api/invoices/{inv['id']}")["invoice"]["balance"] == balance


def test_ai_assistant_staff_scope_and_learning(admin, app):
    ids = set_prices(admin)
    cust = new_customer(admin, phone="9876500042")
    est = admin.ok("post", "/api/estimates", {"customer_id": cust["id"], "items": [{"product_id": ids["teak"], "qty": 1, "length": 6, "width": 6, "thickness": 4}]})["estimate"]
    admin.ok("post", f"/api/estimates/{est['id']}/convert", {})
    emp = make_employee(admin, app, "aiemp")
    d = _ask(emp, "sales this month")  # staff without the reports permission: only their own figures
    assert "Your sales" in d["reply"]["say"] and "₹0" in d["reply"]["say"]
    assert "Only the admin" in _ask(emp, "open price list")["reply"]["say"]
    assert emp.req("post", "/api/agent/ask", {"text": ""}).status_code == 400
    # not understood -> taught once -> understood by everyone
    q = "kuppusamy evlo tharanum"
    d = _ask(admin, q)
    assert d["understood"]["intent"] is None and any(s.get("teach") == "dues" for s in d["reply"]["suggestions"])
    assert admin.ok("post", "/api/agent/teach", {"text": q, "intent": "dues"})["learned"] is True
    assert _ask(emp, q)["understood"]["intent"] == "dues"
    assert admin.req("post", "/api/agent/teach", {"text": q, "intent": "delete_all"}).status_code == 400
    ins = emp.ok("get", "/api/agent/insights")
    assert ins["items"] and ins["items"][0]["ask"]


# ------------------------------------------------------------------ several companies, logos, colour themes
PNG_1PX = (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
           b"\x00\x00\x00\rIDATx\x9cc\xf8\xff\xff?\x00\x05\xfe\x02\xfe\xa7\x35\x81\x84\x00\x00\x00\x00IEND\xaeB`\x82")


def test_companies_settings_logo_and_theme(admin, app):
    co = admin.ok("get", "/api/admin/companies")
    assert len(co["companies"]) == 1 and co["companies"][0]["is_active"]
    first = co["active_id"]
    assert {t["key"] for t in co["themes"]} >= {"teak", "ocean", "forest"}
    # add a second company: copies numbering/terms, not the identity of the first
    r = admin.ok("post", "/api/admin/companies", {"company_name": "Sri Murugan Timbers", "theme": "ocean"})
    second = r["company_id"]
    assert r["active_id"] == first  # adding does not switch
    s2 = admin.ok("get", f"/api/admin/settings?company={second}")
    assert not s2["is_active"] and s2["settings"]["company_name"] == "Sri Murugan Timbers"
    assert s2["settings"]["theme"] == "ocean" and s2["settings"]["phones"] == "" and s2["settings"]["gstin"] == ""
    assert admin.req("post", "/api/admin/companies", {"company_name": "sri murugan timbers"}).status_code == 400
    # edit the second company without touching the active one
    body = {**s2["settings"], "city": "Erode", "invoice_prefix": "SMT", "theme": "forest"}
    out = admin.ok("put", f"/api/admin/settings?company={second}", body)
    assert out["settings"]["city"] == "Erode" and out["settings"]["theme"] == "forest"
    assert admin.req("put", f"/api/admin/settings?company={second}", {**body, "theme": "neon"}).status_code == 400
    assert admin.ok("get", "/api/meta")["settings"]["company_name"] == "SHANKAR TIMBER MART"
    # each company has its own logo (kept in the database)
    default_logo = admin.get(f"/api/logo?company={second}").data
    r = admin.c.post(f"/api/admin/logo?company={second}", data={"logo": (__import__("io").BytesIO(PNG_1PX), "l.png")},
                     headers={"X-CSRF-Token": admin.tok}, content_type="multipart/form-data")
    assert r.status_code == 200, r.get_json()
    assert admin.get(f"/api/logo?company={second}").data == PNG_1PX
    assert admin.get(f"/api/logo?company={first}").data == default_logo
    # switch: meta, public page and theme follow the active company
    admin.ok("post", f"/api/admin/companies/{second}/activate")
    meta = admin.ok("get", "/api/meta")
    assert meta["settings"]["company_name"] == "Sri Murugan Timbers" and meta["settings"]["theme"] == "forest"
    assert "companies" not in meta
    assert admin.ok("get", "/api/public-meta")["company"]["theme"] == "forest"
    assert admin.get("/api/logo").data == PNG_1PX
    # the active company cannot be deleted; an unused inactive one can
    assert admin.req("delete", f"/api/admin/companies/{second}").status_code == 400
    third = admin.ok("post", "/api/admin/companies", {"company_name": "Third Co"})["company_id"]
    admin.ok("delete", f"/api/admin/companies/{third}")
    assert admin.req("get", f"/api/admin/settings?company={third}").status_code == 404


def test_bills_numbered_and_printed_per_company(admin, app):
    ids = set_prices(admin)
    cust = new_customer(admin)
    item = [{"product_id": ids["flush"], "variant_id": ids["flush32"], "qty": 1, "length": 7, "width": 3}]
    first = admin.ok("get", "/api/admin/companies")["active_id"]
    e1 = admin.ok("post", "/api/estimates", {"customer_id": cust["id"], "items": item})["estimate"]
    second = admin.ok("post", "/api/admin/companies", {"company_name": "Second Co", "activate": True})["company_id"]
    s2 = admin.ok("get", "/api/admin/settings")["settings"]
    admin.ok("put", "/api/admin/settings", {**s2, "estimate_prefix": "SEC", "invoice_prefix": "SINV"})
    e2 = admin.ok("post", "/api/estimates", {"customer_id": cust["id"], "items": item})["estimate"]
    assert e1["company_id"] == first and e2["company_id"] == second
    assert e1["number"].startswith("EST/") and e2["number"].startswith("SEC/") and e2["number"].endswith("/0001")
    # an estimate of the first company becomes a bill of the first company, even while the second is active
    inv1 = admin.ok("post", f"/api/estimates/{e1['id']}/convert", {"payment_method": "Cash", "payment_amount": 100})["invoice"]
    assert inv1["company_id"] == first and inv1["number"].startswith("INV/") and inv1["company_name"] == "SHANKAR TIMBER MART"
    assert all(p["company_id"] == first for p in inv1["payments"])
    inv2 = admin.ok("post", f"/api/estimates/{e2['id']}/convert", {})["invoice"]
    assert inv2["number"].startswith("SINV/") and inv2["number"].endswith("/0001")
    for url in (f"/api/pdf/invoice/{inv1['id']}", f"/api/pdf/invoice/{inv2['id']}", f"/api/pdf/estimate/{e2['id']}"):
        r = admin.get(url)
        assert r.status_code == 200 and r.data[:4] == b"%PDF"
    # a company with bills is kept
    admin.ok("post", f"/api/admin/companies/{first}/activate")
    assert admin.req("delete", f"/api/admin/companies/{second}").status_code == 400


def test_old_single_company_settings_become_first_company(tmp_path, monkeypatch):
    """An existing shop (settings key-value rows + logo file) upgrades to one company profile, numbering kept."""
    import sqlite3
    from app import bootstrap_database
    db = tmp_path / "old.db"
    bootstrap_database(str(db))
    conn = sqlite3.connect(db)
    conn.execute("DELETE FROM companies")
    conn.execute("DELETE FROM settings")
    conn.execute("INSERT INTO settings(key, value) VALUES ('company_name', 'OLD SHOP'), ('city', 'Salem'), "
                 "('logo_file', 'logo.png')")
    conn.execute("INSERT INTO counters(name, fy, next_value) VALUES ('invoice', '26-27', 42), ('customer', 'ALL', 9)")
    conn.commit()
    conn.close()
    up = tmp_path / "uploads"
    up.mkdir()
    (up / "logo.png").write_bytes(PNG_1PX)
    bootstrap_database(str(db), upload_dir=str(up))
    conn = sqlite3.connect(db)
    rows_ = conn.execute("SELECT id, name, logo_mime FROM companies").fetchall()
    assert len(rows_) == 1 and rows_[0][1] == "OLD SHOP" and rows_[0][2] == "image/png"
    cid = rows_[0][0]
    counters = dict(((n, f), v) for n, f, v in conn.execute("SELECT name, fy, next_value FROM counters"))
    assert counters[(f"invoice#{cid}", "26-27")] == 42 and counters[("customer", "ALL")] == 9
    assert conn.execute("SELECT value FROM settings WHERE key = 'active_company_id'").fetchone()[0] == str(cid)
    conn.close()


def test_active_company_env_locks_deployment(admin, app, monkeypatch):
    second = admin.ok("post", "/api/admin/companies", {"company_name": "Skill Star Digital Solutions",
                                                        "theme": "ocean"})["company_id"]
    monkeypatch.setenv("ACTIVE_COMPANY", "skill star digital solutions")  # by name (any case) or by id
    assert admin.ok("get", "/api/public-meta")["company"]["company_name"] == "Skill Star Digital Solutions"
    page = admin.get("/").data
    assert b"<title>Skill Star Digital Solutions</title>" in page and b'data-palette="ocean"' in page
    assert admin.get("/manifest.webmanifest").get_json()["name"] == "Skill Star Digital Solutions"
    co = admin.ok("get", "/api/admin/companies")
    assert co["locked"] and co["active_id"] == second
    first = next(c["id"] for c in co["companies"] if c["id"] != second)
    assert admin.req("post", f"/api/admin/companies/{first}/activate").status_code == 409
    monkeypatch.setenv("ACTIVE_COMPANY", "No Such Company")  # unknown: falls back to the normal active company
    assert admin.ok("get", "/api/public-meta")["company"]["company_id"] == first


def test_sample_prices_make_every_product_billable(tmp_path, monkeypatch):
    """With SAMPLE_PRICES on, staff can price every product and option straight away, once per database."""
    monkeypatch.setenv("INSTANCE_DIR", str(tmp_path))
    monkeypatch.delenv("DATABASE_PATH", raising=False)
    app = create_app({"TESTING": True, "SAMPLE_PRICES": True})
    admin = Client(app)
    assert admin.login("admin", "Admin@123").status_code == 200
    emp = make_employee(admin, app)
    cust = new_customer(emp)
    dims = {"sqft": {"length": 7, "width": 3}, "cft": {"length": 8, "width": 6, "thickness": 2},
            "rft": {"length": 7}, "unit": {}}
    for p in admin.ok("get", "/api/catalog?all=1")["products"]:
        for v in (p["variants"] or [None]):
            item = {"product_id": p["id"], "qty": 1, **dims[p["pricing_basis"]]}
            if v:
                item["variant_id"] = v["id"]
            r = emp.req("post", "/api/calc", {"customer_id": cust["id"], "items": [item]})
            assert r.status_code == 200, (p["name"], v and v["name"], r.get_json())
            assert r.get_json()["items"][0]["rate"] > 0
    ply = product(admin, "Commercial Plywood")
    assert {v["name"]: v["effective"]["price"] for v in ply["variants"]}["18 mm"] == 88
    assert product(admin, "UPVC Window")["options"]["sizes"][0] == [4, 4]
    # applied once only: an admin change survives a restart
    admin.ok("put", "/api/admin/price-list", {"products": [{"product_id": ply["id"], "price": 99}]})
    create_app({"TESTING": True, "SAMPLE_PRICES": True})
    assert product(admin, "Commercial Plywood")["price"] == 99
