"""Core APIs: health, meta, catalogue, assistant, logo and PDFs."""
import json
import os

from flask import Blueprint, Response, current_app, g, jsonify, request, send_file

from . import assistant
from .auth import public_user
from .customers import resolve_spoken_customer
from .db import get_db, rows
from .documents import (PAYMENT_METHODS, estimate_response, invoice_response, load_estimate, load_invoice,
                        get_payment)
from .pdf import document_pdf, receipt_pdf
from .settings_store import DEFAULT_LOGO, PUBLIC_KEYS, THEMES, get_logo, get_settings
from .util import STATES, ApiError

bp = Blueprint("api", __name__, url_prefix="/api")


@bp.get("/health")
def health():
    get_db().execute("SELECT 1")
    return jsonify(ok=True)


@bp.get("/public-meta")
def public_meta():
    s = get_settings()
    return jsonify(company={k: s[k] for k in ("company_name", "company_tagline", "phones", "email", "website",
                                              "address_line1", "city", "theme", "company_id", "has_logo",
                                              "logo_url")},
                   demo=current_app.config.get("DEMO_MODE", False))


@bp.get("/logo")
def logo():
    """A company's logo (?company=<id>, default: the active company), or the built-in logo."""
    conn = get_db()
    found = get_logo(conn, request.args.get("company"))
    if not found:
        return send_file(DEFAULT_LOGO, max_age=60)
    data, mime = found
    return Response(data, mimetype=mime, headers={"Cache-Control": "private, max-age=60"})


@bp.get("/meta")
def meta():
    s = get_settings()
    return jsonify(settings={k: s[k] for k in PUBLIC_KEYS if k in s} | {k: s[k] for k in ("company_id", "has_logo",
                                                                                          "logo_url")},
                   themes=[{"key": k, "label": v[0], "label_ta": v[1], "color": v[2]} for k, v in THEMES.items()],
                   states=[{"code": c, "name": n} for c, n in STATES],
                   payment_methods=PAYMENT_METHODS, user=public_user(g.user),
                   ai_engine="llm" if (os.environ.get("ANTHROPIC_API_KEY") and
                                       os.environ.get("AI_ASSISTANT_MODE", "rules").lower() == "llm") else "rules")


@bp.get("/catalog")
def catalog():
    conn = get_db()
    include_all = request.args.get("all") == "1" and g.user["role"] == "admin"
    cats = rows(conn, "SELECT * FROM categories " + ("" if include_all else "WHERE is_active = 1 ")
                + "ORDER BY sort_order, name")
    prods = rows(conn, "SELECT * FROM products " + ("" if include_all else "WHERE is_active = 1 ")
                 + "ORDER BY sort_order, name")
    vars_ = rows(conn, "SELECT * FROM variants " + ("" if include_all else "WHERE is_active = 1 ")
                 + "ORDER BY sort_order, id")
    by = {}
    for v in vars_:
        by.setdefault(v["product_id"], []).append(v)
    for p in prods:
        p["options"] = json.loads(p.pop("options_json") or "{}")
        p["variants"] = by.get(p["id"], [])
        # keywords stay in: the voice agent uses them to understand the shop's own words ("sunmica" → laminate)
        # is something sellable right now?
        has_v = bool(p["variants"])
        def priced(src):
            return src["price"] is not None if p["price_mode"] == "fixed" else \
                (src["min_price"] is not None and src["max_price"] is not None)
        if has_v:
            for v in p["variants"]:
                eff = {k: v[k] if v[k] is not None else p[k] for k in ("price", "min_price", "max_price")}
                v["effective"] = eff
                v["price_set"] = priced(eff)
            p["price_set"] = any(v["price_set"] for v in p["variants"])
        else:
            p["price_set"] = priced(p)
    return jsonify(categories=cats, products=prods)


@bp.post("/assistant/parse")
def assistant_parse():
    data = request.get_json(silent=True) or {}
    text = data.get("text") or ""
    if not text.strip():
        raise ApiError("Say or type something first", field="text")
    conn = get_db()
    result = assistant.parse(text, conn)
    found = resolve_spoken_customer(conn, result.get("customer") or {}, result.get("search_words") or [])
    result["customer_match"] = found["match"]
    result["customer_matches"] = found["matches"]
    result["customer_id_not_found"] = found["id_not_found"]
    result["customer_prefer_new"] = found["prefer_new"]
    # words that found a customer or a product list are understood, not "not understood"
    known = found["matched_words"]
    result["unmatched"] = [u for u in result.get("unmatched") or [] if u.startswith("model ") or not (
        known and set(assistant.tokens(u)) - assistant.STOP - assistant.SEARCH_SKIP <= known)]
    return jsonify(result)


def _issuer(conn, doc):
    """Settings (with logo) of the company that issued a document; the active company for older documents."""
    s = get_settings(conn, doc.get("company_id"))
    s["logo"] = get_logo(conn, s["company_id"])
    return s


def document_file(conn, kind, doc_id):
    """The PDF of an estimate / invoice / receipt the signed-in user may see: (bytes, file name)."""
    if kind == "estimate":
        d = estimate_response(conn, load_estimate(conn, doc_id, include_deleted=True))
        data = document_pdf("estimate", d, _issuer(conn, d), d["tax_summary"])
        name = f"Quotation_{d['number'].replace('/', '-')}.pdf"
    elif kind == "invoice":
        d = invoice_response(conn, load_invoice(conn, doc_id))
        data = document_pdf("invoice", d, _issuer(conn, d), d["tax_summary"])
        name = f"Invoice_{d['number'].replace('/', '-')}.pdf"
    elif kind == "receipt":
        p = get_payment(doc_id).get_json()["payment"]
        data = receipt_pdf(p, _issuer(conn, p))
        name = f"Receipt_{p['receipt_no'].replace('/', '-')}.pdf"
    else:
        raise ApiError("Unknown document", status=404)
    return data, name


@bp.get("/pdf/<kind>/<int:doc_id>")
def pdf(kind, doc_id):
    data, name = document_file(get_db(), kind, doc_id)
    disp = "attachment" if request.args.get("download") == "1" else "inline"
    return Response(data, mimetype="application/pdf",
                    headers={"Content-Disposition": f'{disp}; filename="{name}"', "Cache-Control": "no-store"})
