"""Core APIs: health, meta, catalogue, assistant, logo and PDFs."""
import json
import os

from flask import Blueprint, Response, current_app, g, jsonify, request, send_file

from . import assistant
from .auth import audit, public_user
from .customers import resolve_spoken_customer
from .db import get_db, row, rows, tx
from .documents import (PAYMENT_METHODS, estimate_response, invoice_response, load_estimate, load_invoice,
                        get_payment)
from .pdf import document_pdf, logo_path, receipt_pdf
from .settings_store import PUBLIC_KEYS, get_settings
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
                                              "address_line1", "city")},
                   demo=current_app.config.get("DEMO_MODE", False))


@bp.get("/logo")
def logo():
    s = get_settings()
    p = logo_path(s)
    resp = send_file(p, max_age=300)
    return resp


@bp.get("/meta")
def meta():
    s = get_settings()
    return jsonify(settings={k: s[k] for k in PUBLIC_KEYS if k in s}, states=[{"code": c, "name": n} for c, n in STATES],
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


@bp.get("/pdf/<kind>/<int:doc_id>")
def pdf(kind, doc_id):
    conn = get_db()
    s = get_settings(conn)
    if kind == "estimate":
        d = estimate_response(conn, load_estimate(conn, doc_id, include_deleted=True))
        data = document_pdf("estimate", d, s, d["tax_summary"])
        name = f"Quotation_{d['number'].replace('/', '-')}.pdf"
    elif kind == "invoice":
        d = invoice_response(conn, load_invoice(conn, doc_id))
        data = document_pdf("invoice", d, s, d["tax_summary"])
        name = f"Invoice_{d['number'].replace('/', '-')}.pdf"
    elif kind == "receipt":
        p = get_payment(doc_id).get_json()["payment"]
        data = receipt_pdf(p, s)
        name = f"Receipt_{p['receipt_no'].replace('/', '-')}.pdf"
    else:
        raise ApiError("Unknown document", status=404)
    disp = "attachment" if request.args.get("download") == "1" else "inline"
    return Response(data, mimetype="application/pdf",
                    headers={"Content-Disposition": f'{disp}; filename="{name}"', "Cache-Control": "no-store"})
