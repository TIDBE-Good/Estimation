"""PDF quotations, tax invoices and payment receipts (ReportLab)."""
import io
import os

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle)
from xml.sax.saxutils import escape

from .util import amount_in_words, fmt_num, inr

FONT_DIR = os.path.join(os.path.dirname(__file__), "fonts")
_fonts_ready = False

BROWN = colors.HexColor("#6B4528")
DARK = colors.HexColor("#2B2724")
BEIGE = colors.HexColor("#F3EBDD")
LINE = colors.HexColor("#C9B79C")
MUTED = colors.HexColor("#6E6258")


def _fonts():
    global _fonts_ready
    if _fonts_ready:
        return
    pdfmetrics.registerFont(TTFont("DejaVu", os.path.join(FONT_DIR, "DejaVuSans.ttf")))
    pdfmetrics.registerFont(TTFont("DejaVu-Bold", os.path.join(FONT_DIR, "DejaVuSans-Bold.ttf")))
    pdfmetrics.registerFontFamily("DejaVu", normal="DejaVu", bold="DejaVu-Bold", italic="DejaVu",
                                  boldItalic="DejaVu-Bold")
    from reportlab.lib.fonts import addMapping
    addMapping("DejaVu", 0, 0, "DejaVu")
    addMapping("DejaVu", 1, 0, "DejaVu-Bold")
    _fonts_ready = True


def _styles(accent=BROWN):
    _fonts()
    base = dict(fontName="DejaVu", fontSize=8.2, leading=10.4, textColor=DARK)
    return {
        "n": ParagraphStyle("n", **base),
        "s": ParagraphStyle("s", **{**base, "fontSize": 7.2, "leading": 9, "textColor": MUTED}),
        "b": ParagraphStyle("b", **{**base, "fontName": "DejaVu-Bold"}),
        "r": ParagraphStyle("r", **{**base, "alignment": TA_RIGHT}),
        "rb": ParagraphStyle("rb", **{**base, "alignment": TA_RIGHT, "fontName": "DejaVu-Bold"}),
        "c": ParagraphStyle("c", **{**base, "alignment": TA_CENTER}),
        "h": ParagraphStyle("h", **{**base, "fontName": "DejaVu-Bold", "fontSize": 15, "leading": 18,
                                    "textColor": accent}),
        "title": ParagraphStyle("title", **{**base, "fontName": "DejaVu-Bold", "fontSize": 13, "leading": 16,
                                            "alignment": TA_RIGHT, "textColor": DARK}),
        "th": ParagraphStyle("th", **{**base, "fontName": "DejaVu-Bold", "fontSize": 7.4, "leading": 9,
                                      "textColor": colors.white}),
        "thr": ParagraphStyle("thr", **{**base, "fontName": "DejaVu-Bold", "fontSize": 7.4, "leading": 9,
                                       "textColor": colors.white, "alignment": TA_RIGHT}),
        "grand": ParagraphStyle("grand", **{**base, "fontName": "DejaVu-Bold", "fontSize": 11, "leading": 14,
                                            "alignment": TA_RIGHT, "textColor": accent}),
        "accent": accent,
    }


def _p(text, style):
    return Paragraph(text, style)


def _e(v):
    return escape(str(v if v is not None else ""))


def logo_source(settings):
    """The company's own logo (bytes kept in the database) or the built-in logo file."""
    found = settings.get("logo")
    if found:
        return io.BytesIO(found[0])
    return os.path.join(os.path.dirname(__file__), "static", "img", "logo.png")


def _accent(settings):
    """Main colour of the company's theme (headings, table header, rules)."""
    from .settings_store import THEMES
    t = THEMES.get(settings.get("theme") or "")
    return colors.HexColor(t[2]) if t and settings.get("theme") != "teak" else BROWN


def _header(settings, title, meta_rows, st):
    logo = Image(logo_source(settings), width=24 * mm, height=24 * mm, kind="proportional")
    addr = ", ".join(x for x in [settings["address_line1"], settings["address_line2"], settings["city"]
                                 + (f" - {settings['pincode']}" if settings["pincode"] else ""),
                                 f"{settings['state']} ({settings['state_code']})"] if x)
    company = [
        _p(_e(settings["company_name"]), st["h"]),
        _p(_e(settings["company_tagline"]), st["s"]),
        _p(_e(addr), st["n"]),
        _p(f"Ph: {_e(settings['phones'])}", st["n"]),
        _p(f"{_e(settings['email'])} &nbsp;|&nbsp; {_e(settings['website'])}", st["n"]),
    ]
    if settings.get("gstin"):
        company.append(_p(f"<b>GSTIN:</b> {_e(settings['gstin'])}", st["n"]))
    meta = [_p(_e(title), st["title"]), Spacer(1, 2)]
    for k, v in meta_rows:
        if v:
            meta.append(_p(f"<font color='#6E6258'>{_e(k)}:</font> <b>{_e(v)}</b>", st["r"]))
    t = Table([[logo, company, meta]], colWidths=[27 * mm, 95 * mm, 60 * mm])
    t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                           ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                           ("LINEBELOW", (0, 0), (-1, 0), 1.2, st["accent"])]))
    return t


def _parties(doc, st, customer_code):
    bill = [_p("<b>BILL TO</b>", st["s"]), _p(f"<b>{_e(doc['bill_name'])}</b>", st["n"])]
    if customer_code:
        bill.append(_p(f"Customer ID: {_e(customer_code)}", st["n"]))
    if doc.get("bill_phone"):
        bill.append(_p(f"Phone: {_e(doc['bill_phone'])}", st["n"]))
    if doc.get("bill_gstin"):
        bill.append(_p(f"GSTIN: <b>{_e(doc['bill_gstin'])}</b>", st["n"]))
    if doc.get("billing_address"):
        bill.append(_p(_e(doc["billing_address"]).replace("\n", "<br/>"), st["n"]))
    ship = [_p("<b>DELIVER TO</b>", st["s"]),
            _p(_e(doc.get("delivery_address") or doc.get("billing_address") or "Same as billing").replace("\n", "<br/>"),
               st["n"]),
            Spacer(1, 3),
            _p(f"Place of supply: <b>{_e(doc['place_state'])} ({_e(doc['place_state_code'])})</b>", st["n"]),
            _p("Tax type: <b>" + ("CGST + SGST (intra-state)" if doc["supply_type"] == "intra" else "IGST (inter-state)")
               + "</b>", st["n"])]
    t = Table([[bill, ship]], colWidths=[91 * mm, 91 * mm])
    t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("BOX", (0, 0), (0, 0), 0.6, LINE),
                           ("BOX", (1, 0), (1, 0), 0.6, LINE), ("BACKGROUND", (0, 0), (-1, -1), BEIGE),
                           ("LEFTPADDING", (0, 0), (-1, -1), 5), ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                           ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
    return t


def describe_item(it):
    parts = []
    if it.get("variant_name"):
        parts.append(_e(it["variant_name"]))
    for k, v in (it.get("specs") or {}).items():
        parts.append(f"{_e(k)}: {_e(v)}")
    basis = it["pricing_basis"]
    if basis == "sqft":
        parts.append(f"Size {fmt_num(it['length'])}′ × {fmt_num(it['width'])}′")
    elif basis == "cft":
        parts.append(f"{fmt_num(it['length'])}′ L × {fmt_num(it['width'])}″ W × {fmt_num(it['thickness'])}″ T")
    elif basis == "rft":
        parts.append(f"Length {fmt_num(it['length'])}′")
    text = f"<b>{_e(it['name'])}</b>"
    if parts:
        text += f"<br/><font size='7' color='#6E6258'>{' · '.join(parts)}</font>"
    if it.get("notes"):
        text += f"<br/><font size='7' color='#6E6258'>Note: {_e(it['notes'])}</font>"
    return text


def qty_text(it):
    q = f"{fmt_num(it['qty'])} {_e(it['unit'])}"
    if it["pricing_basis"] != "unit":
        q += f"<br/><font size='7' color='#6E6258'>= {fmt_num(it['measure'])} {_e(it['measure_label'])}</font>"
    return q


def _items_table(items, supply, st):
    head = ["#", "Item & specification", "HSN", "Qty", "Rate ₹", "Taxable ₹", "GST", "Tax ₹", "Amount ₹"]
    data = [[_p(h, st["thr"] if i >= 3 else st["th"]) for i, h in enumerate(head)]]
    for it in items:
        tax = it["cgst"] + it["sgst"] + it["igst"]
        rate_txt = inr(it["rate"])
        if it["pricing_basis"] != "unit":
            rate_txt += f"<br/><font size='6.5' color='#6E6258'>/{_e(it['measure_label'])}</font>"
        disc = f"<br/><font size='6.5' color='#6E6258'>disc −{inr(it['discount'])}</font>" if it["discount"] else ""
        data.append([
            _p(str(it["line_no"]), st["n"]), _p(describe_item(it), st["n"]), _p(_e(it.get("hsn") or "-"), st["n"]),
            _p(qty_text(it), st["r"]), _p(rate_txt, st["r"]), _p(inr(it["taxable"]) + disc, st["r"]),
            _p(f"{fmt_num(it['gst_rate'], 2)}%", st["r"]), _p(inr(tax), st["r"]), _p(inr(it["total"]), st["rb"]),
        ])
    widths = [6, 50, 13, 19, 18, 23, 10, 20, 23]
    t = Table(data, colWidths=[w * mm for w in widths], repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), st["accent"]), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 1), (-1, -1), 0.4, LINE), ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, BEIGE]),
        ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3),
        ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))
    return t


def _totals_block(doc, st, extra_rows=()):
    rows_ = [("Subtotal", inr(doc["subtotal"]))]
    if doc["discount_amount"]:
        label = "Discount" + (f" ({fmt_num(doc['discount_value'], 2)}%)" if doc["discount_type"] == "percent" else "")
        rows_.append((label, "−" + inr(doc["discount_amount"])))
    rows_.append(("Taxable value", inr(doc["taxable_amount"])))
    if doc["supply_type"] == "intra":
        rows_ += [("CGST", inr(doc["cgst"])), ("SGST", inr(doc["sgst"]))]
    else:
        rows_.append(("IGST", inr(doc["igst"])))
    if doc["round_off"]:
        rows_.append(("Round off", ("+" if doc["round_off"] > 0 else "−") + inr(abs(doc["round_off"]))))
    data = [[_p(k, st["r"]), _p(v, st["r"])] for k, v in rows_]
    data.append([_p("<b>GRAND TOTAL</b>", st["rb"]), _p(f"₹ {inr(doc['grand_total'])}", st["grand"])])
    for k, v in extra_rows:
        data.append([_p(k, st["rb"]), _p(v, st["rb"])])
    t = Table(data, colWidths=[38 * mm, 34 * mm])
    t.setStyle(TableStyle([("LINEABOVE", (0, len(rows_)), (-1, len(rows_)), 1, st["accent"]),
                           ("LINEBELOW", (0, len(rows_)), (-1, len(rows_)), 1, st["accent"]),
                           ("TOPPADDING", (0, 0), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.5)]))
    return t


def _tax_table(summary, supply, st):
    if supply == "intra":
        head = ["HSN/SAC", "Taxable ₹", "CGST ₹", "SGST ₹", "Total tax ₹"]
        data = [[_p(h, st["th"] if i == 0 else st["thr"]) for i, h in enumerate(head)]]
        for g in summary:
            half = fmt_num(g["gst_rate"] / 2, 2)
            data.append([_p(f"{_e(g['hsn'])} @{fmt_num(g['gst_rate'], 2)}%", st["n"]), _p(inr(g["taxable"]), st["r"]),
                         _p(f"{inr(g['cgst'])} <font size='6'>({half}%)</font>", st["r"]),
                         _p(f"{inr(g['sgst'])} <font size='6'>({half}%)</font>", st["r"]),
                         _p(inr(g["cgst"] + g["sgst"]), st["r"])])
        widths = [24, 21, 21, 21, 20]
    else:
        head = ["HSN/SAC", "Taxable ₹", "IGST ₹", "Total tax ₹"]
        data = [[_p(h, st["th"] if i == 0 else st["thr"]) for i, h in enumerate(head)]]
        for g in summary:
            data.append([_p(f"{_e(g['hsn'])} @{fmt_num(g['gst_rate'], 2)}%", st["n"]), _p(inr(g["taxable"]), st["r"]),
                         _p(inr(g["igst"]), st["r"]), _p(inr(g["igst"]), st["r"])])
        widths = [30, 26, 26, 25]
    t = Table(data, colWidths=[w * mm for w in widths])
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), DARK), ("LINEBELOW", (0, 1), (-1, -1), 0.4, LINE),
                           ("LEFTPADDING", (0, 0), (-1, -1), 2.5), ("RIGHTPADDING", (0, 0), (-1, -1), 2.5),
                           ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))
    return t


def _bank_block(settings, st):
    lines = []
    if settings.get("bank_name") and settings.get("bank_account_no"):
        lines.append(f"<b>Bank:</b> {_e(settings['bank_name'])} {_e(settings.get('bank_branch'))}")
        lines.append(f"<b>A/c:</b> {_e(settings['bank_account_no'])} &nbsp; <b>IFSC:</b> {_e(settings['bank_ifsc'])}")
        if settings.get("bank_account_name"):
            lines.append(f"<b>A/c name:</b> {_e(settings['bank_account_name'])}")
    if settings.get("upi_id"):
        lines.append(f"<b>UPI:</b> {_e(settings['upi_id'])}")
    return [_p(l, st["n"]) for l in lines]


def _footer(canvas, doc_, settings, label):
    canvas.saveState()
    canvas.setFont("DejaVu", 7)
    canvas.setFillColor(MUTED)
    canvas.drawString(14 * mm, 9 * mm, f"{settings['company_name']} · {label} · This is a computer generated document.")
    canvas.drawRightString(196 * mm, 9 * mm, f"Page {doc_.page}")
    canvas.restoreState()


def _build(story, settings, label, title):
    _fonts()
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=14 * mm, rightMargin=14 * mm, topMargin=12 * mm,
                            bottomMargin=15 * mm, title=title, author=settings["company_name"])
    doc.build(story, onFirstPage=lambda c, d: _footer(c, d, settings, label),
              onLaterPages=lambda c, d: _footer(c, d, settings, label))
    return buf.getvalue()


def _sign_block(settings, st, left):
    sign = [Spacer(1, 22), _p(f"For <b>{_e(settings['company_name'])}</b>", st["r"]), Spacer(1, 18),
            _p("Authorised Signatory", st["r"])]
    t = Table([[left, sign]], colWidths=[110 * mm, 72 * mm])
    t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                           ("RIGHTPADDING", (0, 0), (-1, -1), 0)]))
    return t


def document_pdf(kind, doc, settings, tax_summary):
    """kind: estimate | invoice"""
    st = _styles(_accent(settings))
    is_inv = kind == "invoice"
    title = "TAX INVOICE" if is_inv else "QUOTATION / ESTIMATE"
    if is_inv and doc["status"] == "cancelled":
        title = "TAX INVOICE (CANCELLED)"
    if is_inv:
        meta = [("Invoice No", doc["number"]), ("Invoice date", _d(doc["invoice_date"])),
                ("Time", doc["invoice_time"][:5]), ("Purchase date", _d(doc["purchase_date"])),
                ("Due date", _d(doc["due_date"])), ("Payment", doc["payment_method"]),
                ("Estimate ref", doc.get("estimate_number"))]
    else:
        meta = [("Estimate No", doc["number"]), ("Date", _d(doc["estimate_date"])),
                ("Time", doc["estimate_time"][:5]), ("Valid until", _d(doc["valid_until"])),
                ("Prepared by", doc.get("created_by_name"))]
    story = [_header(settings, title, meta, st), Spacer(1, 5), _parties(doc, st, doc.get("customer_code")),
             Spacer(1, 6), _items_table(doc["items"], doc["supply_type"], st), Spacer(1, 6)]

    extra = []
    if is_inv:
        extra = [("Paid", f"₹ {inr(doc['amount_paid'])}"), ("Balance due", f"₹ {inr(doc['balance'])}"),
                 ("Status", doc["status"].upper())]
    elif doc.get("advance_paid"):
        extra = [("Advance received", f"₹ {inr(doc['advance_paid'])}"), ("Balance", f"₹ {inr(doc['balance'])}")]
    left = [_tax_table(tax_summary, doc["supply_type"], st), Spacer(1, 5),
            _p(f"<b>Amount in words:</b> {_e(amount_in_words(doc['grand_total']))}", st["n"])]
    bank = _bank_block(settings, st)
    if bank and is_inv:
        left += [Spacer(1, 4)] + bank
    tbl = Table([[left, _totals_block(doc, st, extra)]], colWidths=[108 * mm, 74 * mm])
    tbl.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                             ("RIGHTPADDING", (0, 0), (-1, -1), 0)]))
    story.append(KeepTogether([tbl]))
    if doc.get("notes"):
        story += [Spacer(1, 6), _p("<b>Notes</b>", st["b"]), _p(_e(doc["notes"]).replace("\n", "<br/>"), st["n"])]
    if is_inv and doc.get("payments"):
        pays = [p for p in doc["payments"] if not p["is_void"]]
        if pays:
            story += [Spacer(1, 6), _p("<b>Payments received</b>", st["b"])]
            for p in pays:
                story.append(_p(f"{_e(p['receipt_no'])} · {_dt(p['paid_at'])} · {_e(p['method'])}"
                                f"{(' · ' + _e(p['reference'])) if p['reference'] else ''} · <b>₹ {inr(p['amount'])}</b>",
                                st["n"]))
    terms = settings["invoice_terms"] if is_inv else settings["estimate_terms"]
    left = [_p("<b>Terms & Conditions</b>", st["b"]), _p(_e(terms).replace("\n", "<br/>"), st["s"])] if terms else []
    if not is_inv and bank:
        left += [Spacer(1, 4)] + bank
    story += [Spacer(1, 8), KeepTogether([_sign_block(settings, st, left)])]
    return _build(story, settings, title.title(), f"{title} {doc['number']}")


def receipt_pdf(p, settings):
    st = _styles(_accent(settings))
    meta = [("Receipt No", p["receipt_no"]), ("Date", _dt(p["paid_at"])), ("Received by", p.get("created_by_name"))]
    title = "PAYMENT RECEIPT" + (" (VOID)" if p["is_void"] else "")
    against = p.get("invoice_number") or p.get("estimate_number") or "-"
    kind = "Invoice" if p.get("invoice_number") else "Estimate (advance)"
    body = [
        [_p("Received from", st["s"]), _p(f"<b>{_e(p['customer_name'])}</b> ({_e(p['customer_code'])})", st["n"])],
        [_p("Phone", st["s"]), _p(_e(p.get("customer_phone")), st["n"])],
        [_p("Against", st["s"]), _p(f"{kind} <b>{_e(against)}</b>", st["n"])],
        [_p("Payment mode", st["s"]), _p(_e(p["method"]) + (f" · Ref: {_e(p['reference'])}" if p["reference"] else ""),
                                         st["n"])],
        [_p("Amount", st["s"]), _p(f"₹ {inr(p['amount'])}", st["grand"])],
        [_p("In words", st["s"]), _p(_e(amount_in_words(p["amount"])), st["n"])],
    ]
    if p.get("notes"):
        body.append([_p("Notes", st["s"]), _p(_e(p["notes"]), st["n"])])
    if p["is_void"]:
        body.append([_p("VOID", st["b"]), _p(f"Reason: {_e(p.get('void_reason'))}", st["n"])])
    t = Table(body, colWidths=[35 * mm, 147 * mm])
    t.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.6, LINE), ("BACKGROUND", (0, 0), (0, -1), BEIGE),
                           ("LINEBELOW", (0, 0), (-1, -2), 0.3, LINE), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                           ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
    story = [_header(settings, title, meta, st), Spacer(1, 10), t, Spacer(1, 10),
             _sign_block(settings, st, [_p(_e(settings.get("receipt_note") or ""), st["n"])])]
    return _build(story, settings, "Payment Receipt", f"Receipt {p['receipt_no']}")


def _d(s):
    if not s:
        return ""
    y, m, d = str(s)[:10].split("-")
    return f"{d}-{m}-{y}"


def _dt(s):
    if not s:
        return ""
    return f"{_d(s[:10])} {s[11:16]}"
