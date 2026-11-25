"""Pricing rules + GST calculation engine (single source of truth).

Measures:
  unit : billed qty = qty
  sqft : L(ft) x W(ft) per piece      x qty
  cft  : L(ft) x W(in) x T(in) / 144  x qty   (standard Indian timber cubic-foot formula)
  rft  : L(ft) per piece              x qty

GST: intra-state -> CGST + SGST (rate/2 each); inter-state -> IGST (full rate).
A document discount is apportioned to lines pro-rata to their gross value BEFORE tax,
so mixed GST rates stay correct. Grand total is rounded to the nearest rupee.
"""
import json
from decimal import Decimal, ROUND_HALF_UP

from .db import row, rows
from .util import ApiError, D, r2, r3, f2

BASIS_LABEL = {"unit": None, "sqft": "sq.ft", "cft": "cu.ft", "rft": "r.ft"}
MAX_QTY = Decimal("1000000")
MAX_DIM = Decimal("1000")
MAX_RATE = Decimal("100000000")


def _num(v):
    return None if v is None else Decimal(str(v))


def _dim(value, field, label, line_no):
    d = D(value, field=f"items.{line_no}.{field}") if value not in (None, "") else None
    if d is None or d <= 0:
        raise ApiError(f"Line {line_no}: enter {label}", field=f"items.{line_no}.{field}")
    if d > MAX_DIM:
        raise ApiError(f"Line {line_no}: {label} is too large", field=f"items.{line_no}.{field}")
    return d


def measure_for(basis, qty, length=None, width=None, thickness=None):
    qty = Decimal(qty)
    if basis == "unit":
        per = Decimal(1)
    elif basis == "sqft":
        per = Decimal(length) * Decimal(width)
    elif basis == "cft":
        per = Decimal(length) * Decimal(width) * Decimal(thickness) / Decimal(144)
    elif basis == "rft":
        per = Decimal(length)
    else:
        raise ApiError("Unknown pricing basis")
    return r3(per * qty)


def _clean_specs(specs):
    out = {}
    if not specs:
        return out
    if not isinstance(specs, dict):
        raise ApiError("Specifications are not valid")
    for k, v in list(specs.items())[:12]:
        k = str(k).strip()[:40]
        v = str(v).strip()[:120] if v is not None else ""
        if k and v:
            out[k] = v
    return out


def price_source(product, variant):
    """Effective (price, min, max) — variant values override product values."""
    def pick(key):
        if variant is not None and variant.get(key) is not None:
            return _num(variant[key])
        return _num(product.get(key))
    return pick("price"), pick("min_price"), pick("max_price")


def resolve_rate(product, variant, user, given_rate, line_no):
    price, pmin, pmax = price_source(product, variant)
    label = product["name"] + (f" ({variant['name']})" if variant else "")
    field = f"items.{line_no}.rate"
    given = None
    if given_rate not in (None, ""):
        given = D(given_rate, field=field)

    if user["role"] == "admin":
        rate = given
        if rate is None:
            rate = price if price is not None else pmax
        if rate is None:
            raise ApiError(f"Line {line_no}: enter a rate for {label} (price not set yet)", field=field)
        if rate <= 0 or rate > MAX_RATE:
            raise ApiError(f"Line {line_no}: rate must be more than zero", field=field)
        return r2(rate)

    if product["price_mode"] == "fixed":
        if price is None:
            raise ApiError(f"Price not set for {label}. Please ask the admin to set the price.",
                           field=field, code="price_not_set")
        return r2(price)  # employees can never change a fixed price

    if pmin is None or pmax is None:
        raise ApiError(f"Price range not set for {label}. Please ask the admin.", field=field,
                       code="price_not_set")
    rate = given
    if rate is None:
        rate = price if (price is not None and pmin <= price <= pmax) else pmax
    if rate < pmin or rate > pmax:
        raise ApiError(f"Line {line_no}: rate for {label} must be between ₹{pmin:.2f} and ₹{pmax:.2f}",
                       field=field, code="rate_out_of_range")
    return r2(rate)


def build_line(conn, item, user, line_no, include_inactive=False):
    try:
        pid = int(item.get("product_id"))
    except (TypeError, ValueError):
        raise ApiError(f"Line {line_no}: choose a product", field=f"items.{line_no}.product_id")
    product = row(conn, """SELECT p.*, c.name AS category_name, c.kind AS kind, c.is_active AS cat_active
                           FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?""", (pid,))
    if not product:
        raise ApiError(f"Line {line_no}: product not found", field=f"items.{line_no}.product_id")
    if not include_inactive and (not product["is_active"] or not product["cat_active"]):
        raise ApiError(f"Line {line_no}: {product['name']} is no longer available",
                       field=f"items.{line_no}.product_id")

    variants = rows(conn, "SELECT * FROM variants WHERE product_id = ? AND is_active = 1", (pid,))
    variant = None
    vid = item.get("variant_id")
    if vid not in (None, "", 0):
        try:
            vid = int(vid)
        except (TypeError, ValueError):
            raise ApiError(f"Line {line_no}: option not valid", field=f"items.{line_no}.variant_id")
        variant = row(conn, "SELECT * FROM variants WHERE id = ? AND product_id = ?", (vid, pid))
        if not variant or (not variant["is_active"] and not include_inactive):
            raise ApiError(f"Line {line_no}: selected option for {product['name']} is not available",
                           field=f"items.{line_no}.variant_id")
    elif variants:
        raise ApiError(f"Line {line_no}: choose a type/thickness for {product['name']}",
                       field=f"items.{line_no}.variant_id")

    qty = D(item.get("qty"), field=f"items.{line_no}.qty")
    if qty <= 0:
        raise ApiError(f"Line {line_no}: quantity must be more than zero", field=f"items.{line_no}.qty")
    if qty > MAX_QTY:
        raise ApiError(f"Line {line_no}: quantity is too large", field=f"items.{line_no}.qty")
    qty = r3(qty)

    basis = product["pricing_basis"]
    length = width = thickness = None
    if basis in ("sqft", "cft", "rft"):
        length = _dim(item.get("length"), "length", "length (feet)", line_no)
    if basis == "sqft":
        width = _dim(item.get("width"), "width", "width (feet)", line_no)
    if basis == "cft":
        width = _dim(item.get("width"), "width", "width (inches)", line_no)
        thickness = _dim(item.get("thickness"), "thickness", "thickness (inches)", line_no)

    measure = measure_for(basis, qty, length, width, thickness)
    if measure <= 0:
        raise ApiError(f"Line {line_no}: measurement works out to zero", field=f"items.{line_no}.qty")
    rate = resolve_rate(product, variant, user, item.get("rate"), line_no)
    gross = r2(measure * rate)

    return {
        "line_no": line_no,
        "kind": product["kind"],
        "product_id": product["id"],
        "variant_id": variant["id"] if variant else None,
        "category": product["category_name"],
        "name": product["name"],
        "variant_name": variant["name"] if variant else None,
        "specs": _clean_specs(item.get("specs")),
        "notes": (str(item.get("notes") or "").strip())[:300],
        "pricing_basis": basis,
        "unit": product["unit"],
        "length": float(length) if length is not None else None,
        "width": float(width) if width is not None else None,
        "thickness": float(thickness) if thickness is not None else None,
        "qty": float(qty),
        "measure": float(measure),
        "rate": rate,
        "gross": gross,
        "gst_rate": Decimal(str(product["gst_rate"])),
        "hsn": product["hsn"] or "",
        "price_mode": product["price_mode"],
    }


def apportion(total, weights):
    """Split `total` (Decimal, 2dp) across weights so the parts add up exactly."""
    s = sum(weights)
    if total == 0 or s == 0:
        return [Decimal("0.00")] * len(weights)
    parts = [r2(total * w / s) for w in weights]
    diff = total - sum(parts)
    if diff != 0:
        # put the rounding difference on the largest line
        idx = max(range(len(weights)), key=lambda i: weights[i])
        parts[idx] += diff
    return parts


def compute(lines, discount_type="none", discount_value=0, supply_type="intra", round_off=True):
    """lines: output of build_line (rate/gross/gst_rate Decimals). Returns (lines, totals)."""
    if supply_type not in ("intra", "inter"):
        raise ApiError("Supply type must be intra-state or inter-state")
    subtotal = sum((ln["gross"] for ln in lines), Decimal("0.00"))

    discount_type = discount_type or "none"
    if discount_type not in ("none", "percent", "amount"):
        raise ApiError("Discount type is not valid", field="discount_type")
    dv = D(discount_value, field="discount_value", default=0)
    if dv < 0:
        raise ApiError("Discount cannot be negative", field="discount_value")
    if discount_type == "percent":
        if dv > 100:
            raise ApiError("Discount cannot be more than 100%", field="discount_value")
        discount = r2(subtotal * dv / 100)
    elif discount_type == "amount":
        discount = r2(dv)
        if discount > subtotal:
            raise ApiError("Discount cannot be more than the subtotal", field="discount_value")
    else:
        dv = Decimal(0)
        discount = Decimal("0.00")

    shares = apportion(discount, [ln["gross"] for ln in lines])
    taxable_total = cgst_t = sgst_t = igst_t = Decimal("0.00")
    out = []
    for ln, share in zip(lines, shares):
        taxable = ln["gross"] - share
        rate = ln["gst_rate"]
        if supply_type == "intra":
            half = rate / 2
            cgst = r2(taxable * half / 100)
            sgst = r2(taxable * half / 100)
            igst = Decimal("0.00")
        else:
            cgst = sgst = Decimal("0.00")
            igst = r2(taxable * rate / 100)
        total = taxable + cgst + sgst + igst
        taxable_total += taxable
        cgst_t += cgst
        sgst_t += sgst
        igst_t += igst
        o = dict(ln)
        o.update(discount=share, taxable=taxable, cgst=cgst, sgst=sgst, igst=igst, total=total)
        out.append(o)

    tax = cgst_t + sgst_t + igst_t
    raw = taxable_total + tax
    grand = raw.quantize(Decimal("1"), rounding=ROUND_HALF_UP) if round_off else raw
    totals = {
        "subtotal": subtotal,
        "discount_type": discount_type,
        "discount_value": dv,
        "discount_amount": discount,
        "taxable_amount": taxable_total,
        "cgst": cgst_t,
        "sgst": sgst_t,
        "igst": igst_t,
        "total_tax": tax,
        "round_off": r2(grand - raw),
        "grand_total": r2(grand),
        "supply_type": supply_type,
    }
    return out, totals


def tax_summary(lines, supply_type):
    """Group by HSN + rate for the document's tax table."""
    groups = {}
    for ln in lines:
        key = (ln.get("hsn") or "-", float(ln["gst_rate"]))
        g = groups.setdefault(key, {"hsn": key[0], "gst_rate": key[1], "taxable": Decimal(0),
                                    "cgst": Decimal(0), "sgst": Decimal(0), "igst": Decimal(0)})
        for k in ("taxable", "cgst", "sgst", "igst"):
            g[k] += Decimal(str(ln[k]))
    return [{k: (f2(v) if isinstance(v, Decimal) else v) for k, v in g.items()}
            for g in sorted(groups.values(), key=lambda x: (x["gst_rate"], x["hsn"]))]


def check_discount_permission(user, totals):
    if totals["discount_amount"] <= 0 or user["role"] == "admin":
        return
    if not user["perm_discount"]:
        raise ApiError("You do not have permission to give discounts", status=403, field="discount_value")
    if totals["subtotal"] > 0:
        pct = totals["discount_amount"] * 100 / totals["subtotal"]
        if pct > Decimal(str(user["max_discount_pct"])) + Decimal("0.001"):
            raise ApiError(f"Your maximum allowed discount is {user['max_discount_pct']:g}%",
                           status=403, field="discount_value")


def serialize_line(ln):
    out = {}
    for k, v in ln.items():
        out[k] = f2(v) if isinstance(v, Decimal) else v
    out["gst_rate"] = float(ln["gst_rate"])
    out["measure_label"] = BASIS_LABEL.get(ln["pricing_basis"]) or ln["unit"]
    return out


def serialize_totals(t):
    return {k: (f2(v) if isinstance(v, Decimal) else v) for k, v in t.items()}


def lines_from_db(item_rows):
    """Re-hydrate stored items for summaries / PDFs."""
    out = []
    for it in item_rows:
        d = dict(it)
        d["specs"] = json.loads(d.pop("specs_json") or "{}")
        d["measure_label"] = BASIS_LABEL.get(d["pricing_basis"]) or d["unit"]
        out.append(d)
    return out
