"""Ready-made SAMPLE rates and standard sizes for the whole catalogue, so a demo can bill straight away.

Rates are in rupees BEFORE GST, per the product's measure (cu.ft, sq.ft, r.ft or per piece/sheet/trip).
They are typical market figures for a demo, not any shop's real prices; the admin can change every one in
Price List. They are applied ONCE per database (settings key below), then never touched again, so later
edits by the admin are kept. `python manage.py sample-prices` applies them again on request.
"""
import json

from .util import now_str

FLAG = "sample_prices_v2"

DOOR_SIZES = [[7, 3], [7, 3.5], [7, 2.5], [6.75, 2.75], [6.5, 3], [6.5, 2.5]]

# product name -> fixed price, or {variant: price}, or ("range", default, min, max)
PRICES = {
    # Timber, per cu.ft
    "Mahogany": 2600, "Malaysian White Sal": 1900, "Red Meranti (Malaysian)": 2200, "Padauk Wood": 3900,
    "Burma Teak": 4800, "African Teak": 3600, "Pine Wood": 1600, "Maple Wood": 2900, "Beech Wood": 2500,
    "White Ash Wood": 3200, "Oak Wood": 3400,
    # Plywood & MDF, per sq.ft (laminate / veneer per sheet)
    "Commercial Plywood": {"4 mm": 28, "6 mm": 38, "9 mm": 52, "12 mm": 64, "16 mm": 80, "18 mm": 88, "19 mm": 92,
                           "25 mm": 118},
    "Waterproof Plywood": {"4 mm": 40, "6 mm": 55, "9 mm": 72, "12 mm": 92, "16 mm": 112, "18 mm": 124,
                           "19 mm": 130, "25 mm": 165},
    "PVC Plywood": {"6 mm": 55, "9 mm": 70, "12 mm": 85, "16 mm": 105, "18 mm": 115},
    "Rubberwood Plywood": {"12 mm": 95, "18 mm": 130, "25 mm": 170},
    "Flexi Plywood": {"3 mm": 40, "4 mm": 48, "5 mm": 55, "6 mm": 62, "8 mm": 78},
    "Film Faced Shuttering Plywood": {"12 mm": 60, "15 mm": 70, "18 mm": 82},
    "Russian Birch Plywood": {"6 mm": 110, "9 mm": 140, "12 mm": 175, "15 mm": 210, "18 mm": 245},
    "Prelam MDF Board": {"8 mm": 42, "12 mm": 56, "18 mm": 74, "25 mm": 98},
    "Plain MDF Board": {"2.5 mm": 14, "6 mm": 24, "9 mm": 32, "12 mm": 40, "18 mm": 55, "25 mm": 74},
    "Decorative Laminate": {"0.8 mm": 950, "1 mm": 1250, "1.25 mm": 1600},
    "Decorative Veneer": 2800,
    # Doors, per sq.ft (frame per r.ft)
    "Veneer Door": {"30 mm": 340, "32 mm": 370, "35 mm": 410},
    "Laminate Door": {"30 mm": 260, "32 mm": 285, "35 mm": 320},
    "Veneer Foil Door": {"30 mm": 280, "32 mm": 300},
    "Membrane Door": {"30 mm": 420, "32 mm": 450},
    "Printed Door": {"30 mm": 300, "32 mm": 320},
    "Flush Door": {"30 mm": 190, "32 mm": 210, "35 mm": 240},
    "WPC Door - Plain": {"30 mm": 330},
    "WPC Door - UV Printed": {"30 mm": 380},
    "WPC Door - Painted": {"30 mm": 420},
    "WPC Door Frame": {"3 x 2 in": 95, "4 x 2 in": 125, "4 x 2.5 in": 150, "5 x 2.5 in": 185},
    # Windows & doors, per sq.ft
    "UPVC Window": {"Slider": 650, "Casement": 780, "Tilt & Turn": 950, "Combination": 820, "Villa": 900,
                    "Bay": 1050, "Glass to Glass": 1150},
    "Aluminium Window": {"Slider": 520, "Casement": 620, "Tilt & Turn": 780, "Louvers": 480},
    "UPVC Door": {"Slider": 850, "Casement": 900, "French": 1050},
    "Aluminium Door": {"Slider": 700, "Casement": 760, "Folding": 950},
    "Hybrid Material Door": 1200,
    "Engineered Wooden Door": 950,
    # Modular interiors (staff may quote within the range)
    "Modular Kitchen": ("range", 1800, 1400, 2600),
    "Wardrobe": ("range", 1500, 1200, 2200),
    "TV Unit": ("range", 1400, 1100, 2000),
    "Turnkey Home Interiors": ("range", 450000, 250000, 1500000),
    "Turnkey Office Interiors": ("range", 350000, 150000, 1500000),
    # Services
    "Timber Cutting": ("range", 120, 80, 200),
    "Planing": ("range", 12, 8, 20),
    "Door Making": ("range", 3500, 2500, 6000),
    "Door Frame Making": ("range", 90, 60, 150),
    "Window Frame Making": ("range", 80, 55, 140),
    # Charges
    "Transportation": ("range", 1500, 500, 6000),
    "Loading / Unloading": ("range", 500, 200, 2000),
    "Labour": ("range", 1000, 800, 1500),
    "Installation": ("range", 750, 300, 5000),
    "Other Charges": ("range", 500, 100, 10000),
}

# Standard sizes (feet, L x W) for per-sq.ft products that had none, so the size chips are ready to tap.
SIZES = {
    "UPVC Window": [[4, 4], [4, 3], [3, 3], [5, 4], [6, 4]],
    "Aluminium Window": [[4, 4], [4, 3], [3, 3], [5, 4], [6, 4]],
    "UPVC Door": [[7, 3], [7, 4], [7, 6], [7, 8]],
    "Aluminium Door": [[7, 3], [7, 4], [7, 6], [7, 8]],
    "Hybrid Material Door": DOOR_SIZES,
    "Engineered Wooden Door": DOOR_SIZES,
    "Modular Kitchen": [[10, 3], [12, 3], [8, 3], [14, 3]],
    "Wardrobe": [[7, 6], [7, 4], [7, 8], [8, 6]],
    "TV Unit": [[6, 4], [8, 5], [10, 6]],
}

# Products the admin added that are not in the list above: a fixed rate by measure.
FALLBACK = {"cft": 2400, "sqft": 90, "rft": 120, "unit": 500}


def _price_for(product, variant_names):
    """(mode, price, min, max, {variant: price})."""
    spec = PRICES.get(product["name"])
    if spec is None:
        if product["price_mode"] == "range":
            p = FALLBACK.get(product["pricing_basis"], 500)
            return "range", p, round(p * 0.6), round(p * 2), {}
        return "fixed", FALLBACK.get(product["pricing_basis"], 500), None, None, {}
    if isinstance(spec, tuple):
        _, p, lo, hi = spec
        return "range", p, lo, hi, {}
    if isinstance(spec, dict):
        # an option the list does not know falls back to the product price (the dearest option)
        return "fixed", max(spec.values()), None, None, {n: spec[n] for n in variant_names if n in spec}
    return "fixed", spec, None, None, {}


def _band(price):
    """Min / max around a fixed rate (10% below, 15% above)."""
    return round(price * 0.9), round(price * 1.15)


def apply_sample_prices(conn):
    """Set a valid rate for every product and option, and fill missing standard sizes. Returns products done."""
    ts = now_str()
    done = 0
    for p in conn.execute("SELECT id, name, price_mode, pricing_basis, options_json FROM products").fetchall():
        pid, name, mode, basis, opts_json = p[0], p[1], p[2], p[3], p[4]
        vrows = conn.execute("SELECT id, name FROM variants WHERE product_id = ?", (pid,)).fetchall()
        mode, price, lo, hi, vprices = _price_for({"name": name, "price_mode": mode, "pricing_basis": basis},
                                                  [v[1] for v in vrows])
        try:
            opts = json.loads(opts_json or "{}")
        except ValueError:
            opts = {}
        if basis == "sqft" and not opts.get("sizes") and name in SIZES:
            opts["sizes"] = SIZES[name]
        if mode == "fixed":  # staff always bill `price`; min / max are filled as a ready range in case of a switch
            lo, hi = _band(price)
        conn.execute("UPDATE products SET price_mode = ?, price = ?, min_price = ?, max_price = ?, options_json = ?,"
                     " updated_at = ? WHERE id = ?", (mode, price, lo, hi, json.dumps(opts), ts, pid))
        for vid, vname in vrows:
            vp = vprices.get(vname, price)  # every option gets its own rate (unknown option: product rate)
            vlo, vhi = _band(vp) if mode == "fixed" else (lo, hi)
            if mode != "fixed":
                vp = price
            conn.execute("UPDATE variants SET price = ?, min_price = ?, max_price = ? WHERE id = ?",
                         (vp, vlo, vhi, vid))
        done += 1
    conn.execute("INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                 (FLAG, ts))
    conn.execute("INSERT INTO audit_log(username, action, entity, summary, created_at) VALUES (?,?,?,?,?)",
                 ("system", "price_change", "product", f"Sample rates and sizes set for {done} products", ts))
    return done


def sample_prices_once(conn):
    """Apply the sample rates the first time this database starts with this version."""
    if conn.execute("SELECT 1 FROM settings WHERE key = ?", (FLAG,)).fetchone():
        return 0
    return apply_sample_prices(conn)
