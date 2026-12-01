"""Voice learning: the shop's own memory of what the speech engine hears and what it really meant.

The speech engine (inside Chrome / Edge) cannot be retrained by an app, so the app learns around it:
- every time someone corrects a misheard answer, the pair (heard → meant) is remembered for the whole shop;
- the shop's own words (customer names, cities, products) are handed to the engine as likely words, fresh each day.
"""
import re

from flask import Blueprint, g, jsonify, request

from .auth import admin_required
from .db import get_db, rows, scalar, tx
from .util import ApiError, clean_text, now_str

bp = Blueprint("voice", __name__, url_prefix="/api/voice")

KINDS = {"name", "address", "city", "req_product_type", "req_product", "req_size", "req_colour", "est_variant", "text"}
# (the AI assistant also stores "intent" entries through remember(); /learn does not accept that kind)
MAX_ITEMS = 3000


def _norm(text):
    """The key a heard phrase is remembered by: lower case, single spaces, no punctuation (any script)."""
    return re.sub(r"[^\w஀-௿]+", " ", str(text or "").lower()).strip()[:120]


@bp.get("/memory")
def memory():
    """Everything learned (most used first) + the shop's own words, for the voice assistant to use."""
    conn = get_db()
    items = rows(conn, "SELECT kind, heard, value, lang, uses FROM voice_memory ORDER BY uses DESC, updated_at DESC LIMIT ?",
                 (MAX_ITEMS,))
    cities = [r["city"] for r in rows(conn, """SELECT MIN(city) AS city, COUNT(*) AS n FROM customers WHERE is_deleted = 0
                AND city IS NOT NULL AND city <> '' GROUP BY LOWER(city) ORDER BY n DESC, MIN(city) LIMIT 200""")]
    names = [r["name"] for r in rows(conn, "SELECT name FROM customers WHERE is_deleted = 0 ORDER BY id DESC LIMIT 300")]
    return jsonify(items=items, vocabulary={"city": cities, "name": names},
                   learned=scalar(conn, "SELECT COUNT(*) FROM voice_memory"))


@bp.post("/learn")
def learn():
    """Remember that `heard` meant `value` (for one kind of answer). Repeated corrections count up."""
    d = request.get_json(silent=True) or {}
    kind = str(d.get("kind") or "")
    if kind not in KINDS:
        raise ApiError("Unknown kind of answer", field="kind")
    value = clean_text(d.get("value"), "value", max_len=200, label="Answer")
    lang = clean_text(d.get("lang"), "lang", max_len=10)
    return jsonify(ok=True, learned=remember(get_db(), kind, d.get("heard"), value, lang))


def remember(conn, kind, heard, value, lang=""):
    """Store (or count up) heard → value for the whole shop. Also used by the AI assistant ("intent" kind).
    Returns False when there is nothing to learn (empty, or heard already equals the value)."""
    heard = _norm(heard)
    if not heard or not value or _norm(value) == heard:
        return False
    ts = now_str()
    with tx(conn):
        conn.execute("""INSERT INTO voice_memory(kind, heard, value, lang, uses, created_by, created_at, updated_at)
                        VALUES (?, ?, ?, ?, 1, ?, ?, ?)
                        ON CONFLICT(kind, heard) DO UPDATE SET value = excluded.value, lang = excluded.lang,
                          uses = voice_memory.uses + 1, updated_at = excluded.updated_at""",
                     (kind, heard, value, lang or "", g.user["id"], ts, ts))
        # keep the memory small: forget the least used, oldest entries beyond the limit
        conn.execute("""DELETE FROM voice_memory WHERE id IN (SELECT id FROM voice_memory
                        ORDER BY uses DESC, updated_at DESC LIMIT -1 OFFSET ?)""", (MAX_ITEMS,))
    return True


@bp.delete("/memory")
@admin_required
def forget_all():
    conn = get_db()
    with tx(conn):
        n = conn.execute("DELETE FROM voice_memory").rowcount
    return jsonify(ok=True, forgotten=n)
