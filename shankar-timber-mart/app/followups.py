"""WhatsApp follow-up of estimates that were not billed.

Every estimate that is not billed is listed. Nothing is sent until someone taps "Start" for that customer; from then
on (day 1 = the day it was started) the customer gets one WhatsApp message a day, for the number of days chosen in
Settings → WhatsApp (7 unless changed), asking them to buy.
Two ways to send:

* Automatic: "Start" on a customer. The WhatsApp sender program on the shop computer
  (whatsapp-sender/, Baileys: the company WhatsApp linked like WhatsApp Web, no WhatsApp API) asks this app every
  few seconds for messages to send. Today's message goes at once; later days go at the chosen send time.
* By hand: "Send" opens the customer's WhatsApp chat with the message written; press Send there.

Either way a follow-up ends by itself when the estimate is billed, cancelled or deleted, after day 7, or when it is
stopped by hand (not interested, bought elsewhere ...).
"""
import base64
import hashlib
import json
import os
import re
import secrets
import time
from datetime import datetime, timedelta

from flask import Blueprint, Response, current_app, g, jsonify, request

from . import wa_service
from .auth import audit
from .db import get_db, row, rows, tx
from .documents import doc_scope
from .settings_store import active_company_id, get_settings
from .util import LOCAL_TZ, ApiError, inr, now, now_str, today_str

bp = Blueprint("followups", __name__, url_prefix="/api/followups")
sender_bp = Blueprint("wa_sender", __name__, url_prefix="/api/wa-sender")

DEFAULT_DAYS = 7           # follow-up length unless changed in Settings → WhatsApp
MAX_DAYS = 90
RECENT_DAYS = 45            # finished / billed / stopped follow-ups are listed for this long
SENDER_ONLINE_SECONDS = 90  # the sender asks every ~15 s: quiet longer than this = not running
CLAIM_TIMEOUT_MIN = 10      # a message taken by the sender but never reported back is offered again
QUEUE_EVERY_SECONDS = 30    # the sender asks every few seconds (for chat); the daily queue is looked at this often
_last_queue = 0.0

# one message for each day; {valid} is a sentence about the price date, left out once that date has passed
MESSAGES = {
    "en": [
        "Hello {name}, thank you for visiting {company}. Your estimate {number} for ₹{total} is ready. "
        "If you have any question about the products, sizes or rates, just reply here. We are happy to help.",
        "Hello {name}, a gentle reminder about your estimate {number} (₹{total}) from {company}. "
        "Shall we keep the material ready for you? Reply here or call us on {phones}.",
        "Hello {name}, just checking on your estimate {number} (₹{total}).{valid} "
        "Confirm your order and we will get everything ready for you. — {company}",
        "Hello {name}, do you need any change in quantity, size or brand in estimate {number}? "
        "We can revise it quickly. Reply here or call {phones}. — {company}",
        "Hello {name}, confirm estimate {number} (₹{total}) and we will set the material aside for you "
        "and arrange delivery at your convenience. — {company}",
        "Hello {name}, you can confirm estimate {number} with a small advance by UPI or cash, "
        "and we will start preparing your order right away. — {company}",
        "Hello {name}, this is our last reminder for estimate {number} (₹{total}).{valid} "
        "Reply YES to confirm, or call {phones}. Thank you, we would be glad to serve you. — {company}",
    ],
    "ta": [
        "வணக்கம் {name}, {company} கடைக்கு வந்ததற்கு நன்றி. உங்கள் மதிப்பீடு {number} (₹{total}) தயார். "
        "பொருட்கள், அளவுகள் அல்லது விலை பற்றி ஏதேனும் கேள்வி இருந்தால் இங்கே பதில் அனுப்புங்கள்.",
        "வணக்கம் {name}, {company} வழங்கிய உங்கள் மதிப்பீடு {number} (₹{total}) பற்றிய நினைவூட்டல். "
        "பொருட்களை உங்களுக்காகத் தயாராக வைக்கட்டுமா? பதில் அனுப்புங்கள் அல்லது {phones} எண்ணில் அழையுங்கள்.",
        "வணக்கம் {name}, உங்கள் மதிப்பீடு {number} (₹{total}) பற்றி கேட்கிறோம்.{valid} "
        "ஆர்டரை உறுதி செய்தால் எல்லாவற்றையும் தயார் செய்து விடுகிறோம். — {company}",
        "வணக்கம் {name}, மதிப்பீடு {number}-இல் எண்ணிக்கை, அளவு அல்லது பிராண்ட் மாற்ற வேண்டுமா? "
        "உடனே மாற்றித் தருகிறோம். இங்கே பதில் அனுப்புங்கள் அல்லது {phones} எண்ணில் அழையுங்கள். — {company}",
        "வணக்கம் {name}, மதிப்பீடு {number} (₹{total}) உறுதி செய்தால், உங்களுக்கான பொருட்களை ஒதுக்கி வைத்து "
        "உங்கள் வசதிப்படி டெலிவரி செய்கிறோம். — {company}",
        "வணக்கம் {name}, சிறிய முன்பணம் (UPI அல்லது ரொக்கம்) செலுத்தி மதிப்பீடு {number}-ஐ உறுதி செய்யலாம்; "
        "உடனே உங்கள் ஆர்டரைத் தயார் செய்யத் தொடங்குவோம். — {company}",
        "வணக்கம் {name}, மதிப்பீடு {number} (₹{total}) பற்றிய கடைசி நினைவூட்டல் இது.{valid} "
        "உறுதி செய்ய YES என்று பதில் அனுப்புங்கள் அல்லது {phones} எண்ணில் அழையுங்கள். நன்றி! — {company}",
    ],
}
VALID = {"en": " The prices are held until {date}.", "ta": " விலைகள் {date} வரை செல்லும்."}


# ------------------------------------------------------------------ shop-wide settings (key/value table)
def _get(conn, key, default=None):
    r = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return r[0] if r and r[0] is not None else default


def _set(conn, key, value):
    conn.execute("INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                 (key, value))


def follow_days(conn=None):
    """How many days a follow-up runs (one message a day), as chosen in Settings → WhatsApp."""
    if "wa_days" not in g:
        try:
            n = int(_get(conn or get_db(), "wa_followup_days", DEFAULT_DAYS))
        except (TypeError, ValueError):
            n = DEFAULT_DAYS
        g.wa_days = min(max(n, 1), MAX_DAYS)
    return g.wa_days


def template_no(day, n):
    """Which of the written messages goes on `day` of an `n`-day follow-up: day 1 the welcome, the last day the last
    reminder, the days between take the reminders in turn."""
    last = len(MESSAGES["en"]) - 1
    if day <= 1:
        return 0
    if day >= n:
        return last
    return 1 + (day - 2) % (last - 1)


def send_time(conn):
    t = _get(conn, "wa_send_time", "10:00")
    return t if re.fullmatch(r"\d\d:\d\d", t or "") else "10:00"


def sender_status(conn):
    st = json.loads(_get(conn, "wa_sender_state", "{}") or "{}")
    seen = _get(conn, "wa_sender_seen")
    online = bool(seen) and (now() - datetime.strptime(seen, "%Y-%m-%d %H:%M:%S")).total_seconds() < SENDER_ONLINE_SECONDS
    online = online and st.get("state") not in ("closed", "replaced")   # window closed / stopped itself
    state = st.get("state") if online else ("replaced" if st.get("state") == "replaced" else "offline")
    waiting = online and state == "qr"
    return {"has_key": bool(_get(conn, "wa_sender_key")), "online": online, "state": state,
            "ready": online and state == "open", "me": st.get("me") or "", "name": st.get("name") or "",
            "qr": st.get("qr") if waiting else None,
            "last_seen": seen, "send_time": send_time(conn), "days": follow_days(conn), **wa_service.status(current_app)}


def _wake_sender(admin_view=False):
    """Make sure the sender runs next to the app (it is started by the app itself)."""
    if admin_view or wa_service.linked_before():
        wa_service.ensure(current_app._get_current_object(),
                          f"http://127.0.0.1:{request.environ.get('SERVER_PORT') or 8000}")


# ------------------------------------------------------------------ messages and plan
def _days_since(date_str, today):
    return (datetime.strptime(today, "%Y-%m-%d") - datetime.strptime(date_str, "%Y-%m-%d")).days


def plan_day(start, today):
    """Which follow-up day today is: 1 on the day it was started … n; None when not started or the days are over."""
    if not start:
        return None
    d = _days_since(start, today) + 1
    return d if 1 <= d <= follow_days() else None


def whatsapp_number(*phones):
    """The first usable Indian mobile number, as WhatsApp wants it (91 + 10 digits); "" when there is none."""
    for p in phones:
        d = re.sub(r"\D", "", str(p or "")).lstrip("0")
        if len(d) == 12 and d.startswith("91"):
            d = d[2:]
        if len(d) == 10 and d[0] in "6789":
            return "91" + d
    return ""


def message(e, day, lang, settings, today):
    phones = settings.get("whatsapp_number") or (settings.get("phones") or "").split(",")[0].strip() or "us"
    total = inr(e["grand_total"])
    total = total[:-3] if total.endswith(".00") else total
    vu = e.get("valid_until")
    valid = VALID[lang].format(date=datetime.strptime(vu, "%Y-%m-%d").strftime("%d-%m-%Y")) if vu and vu >= today else ""
    return MESSAGES[lang][template_no(day, follow_days())].format(name=(e["bill_name"] or "").strip() or "Sir/Madam",
                                          company=settings.get("company_name") or "our shop", number=e["number"],
                                          total=total, phones=phones, valid=valid)


def describe(e, sent, outbox, today):
    """Where one estimate's follow-up stands. sent: {day: sent_at}; outbox: {day: outbox row}."""
    start = e["followup_start"]
    span = _days_since(start, today) + 1 if start else 0       # 1 on the day the follow-up was started
    n = follow_days()
    d = span if 1 <= span <= n else None
    today_msg = outbox.get(d) if d else None
    sent_today = next((k for k, at in sent.items() if at[:10] == today), None)
    if e["status"] == "converted":
        state = "billed"
    elif e["followup_stopped_at"]:
        state = "stopped"
    elif not e["wa"]:
        state = "no_phone"
    elif not start:
        state = "not_started"       # waits for "Start"
    elif span > n:
        state = "finished"
    elif sent_today:
        state = "sent_today"
    elif today_msg and today_msg["status"] in ("queued", "sending"):
        state = "queued"
    elif today_msg and today_msg["status"] == "failed":
        state = "failed"
    elif e["followup_auto_at"]:
        state = "auto_waiting"      # automatic: today's message goes at the send time
    else:
        state = "due"
    return {"state": state, "day": d, "sent_today": sent_today, "sent_count": len(sent),
            "auto": bool(e["followup_auto_at"]), "error": today_msg["error"] if today_msg and state == "failed" else None}


def _estimates(conn, today, scoped=True, ids=None, auto_only=False):
    """Every estimate not billed (open, any date), and the recently billed ones that had a follow-up."""
    where, params = doc_scope("e") if scoped else ("1=1", [])
    since = (datetime.strptime(today, "%Y-%m-%d") - timedelta(days=MAX_DAYS + RECENT_DAYS)).strftime("%Y-%m-%d")
    extra = f" AND e.id IN ({','.join('?' * len(ids))})" if ids else ""
    if auto_only:
        extra += " AND e.status = 'open' AND e.followup_auto_at IS NOT NULL AND e.followup_stopped_at IS NULL"
    return rows(conn, f"""SELECT e.id, e.number, e.status, e.estimate_date, e.valid_until, e.bill_name, e.bill_phone,
                          e.grand_total, e.invoice_id, e.company_id, e.followup_stopped_at, e.followup_auto_at,
                          e.followup_lang, e.followup_start, e.created_by,
                          c.phone AS customer_phone, c.whatsapp AS customer_whatsapp, c.code AS customer_code,
                          i.number AS invoice_number, u.full_name AS created_by_name
                          FROM estimates e JOIN customers c ON c.id = e.customer_id
                          LEFT JOIN invoices i ON i.id = e.invoice_id
                          LEFT JOIN users u ON u.id = e.created_by
                          WHERE e.is_deleted = 0 AND (e.status = 'open' OR (e.status = 'converted'
                          AND COALESCE(e.followup_start, e.estimate_date) >= ?))
                          AND {where}{extra} ORDER BY e.estimate_date DESC, e.id DESC""",
                [since] + params + list(ids or []))


def _by_estimate(conn, table, cols, ids):
    out = {}
    if ids:
        for r in rows(conn, f"SELECT estimate_id, {cols} FROM {table} WHERE estimate_id IN ({','.join('?' * len(ids))})",
                      ids):
            out.setdefault(r["estimate_id"], {})[r["day"]] = r
    return out


def _load(conn, today, scoped=True, ids=None, auto_only=False):
    ests = _estimates(conn, today, scoped, ids, auto_only)
    eids = [e["id"] for e in ests]
    sent = {k: {d: r["sent_at"] for d, r in v.items()}
            for k, v in _by_estimate(conn, "estimate_followups", "day, sent_at", eids).items()}
    outbox = _by_estimate(conn, "whatsapp_outbox", "id, day, status, error, created_at", eids)
    settings = {}
    out = []
    for e in ests:
        s = sent.get(e["id"], {})
        if e["status"] == "converted" and not s:
            continue  # billed without any follow-up: nothing to show
        e["wa"] = whatsapp_number(e["customer_whatsapp"], e["bill_phone"], e["customer_phone"])
        e.update(describe(e, s, outbox.get(e["id"], {}), today))
        # today's message (what the automatic sender puts in the outbox)
        if e["day"]:
            cid = e["company_id"]
            if cid not in settings:
                settings[cid] = get_settings(conn, cid)
            e["messages"] = {lang: message(e, e["day"], lang, settings[cid], today) for lang in MESSAGES}
        out.append(e)
    return out


RUNNING = ("due", "failed", "sent_today", "queued", "auto_waiting")
LISTED = ("not_started", "no_phone", "finished") + RUNNING     # every estimate not billed (and not stopped)


# ------------------------------------------------------------------ automatic queue
def queue_due(conn, today=None, at=None, only=None, ignore_time=False):
    """Put today's message of every automatic follow-up in the outbox (once a day each). Before the send time only
    `ignore_time` ones (just started by hand) go. Returns how many were queued."""
    today = today or today_str()
    at = at or now().strftime("%H:%M")
    if not ignore_time and at < send_time(conn):
        return 0
    n = 0
    for e in _load(conn, today, scoped=False, ids=only, auto_only=True):
        if not e["auto"] or e["state"] != "auto_waiting":
            continue
        lang = e["followup_lang"] if e["followup_lang"] in MESSAGES else "en"
        cur = conn.execute("INSERT INTO whatsapp_outbox(estimate_id, day, phone, body, lang, status, created_by, "
                           "created_at) VALUES (?,?,?,?,?,'queued',?,?) ON CONFLICT(estimate_id, day) DO NOTHING",
                           (e["id"], e["day"], e["wa"], e["messages"][lang], lang, e["created_by"], now_str()))
        n += cur.rowcount or 0
    return n


def _tidy_outbox(conn, today):
    """Messages that can no longer go: a day that has passed, or a follow-up that ended."""
    conn.execute("UPDATE whatsapp_outbox SET status = 'cancelled', error = 'The WhatsApp sender was not running that day' "
                 "WHERE status IN ('queued','sending') AND substr(created_at, 1, 10) < ?", (today,))
    conn.execute("""UPDATE whatsapp_outbox SET status = 'cancelled', error = 'Follow-up ended'
                    WHERE status IN ('queued','sending') AND estimate_id IN (SELECT id FROM estimates WHERE
                    status <> 'open' OR is_deleted = 1 OR followup_stopped_at IS NOT NULL)""")
    # the number of days was made shorter in Settings: a message for a day past the new last day does not go
    conn.execute("UPDATE whatsapp_outbox SET status = 'cancelled', error = 'Follow-up days were shortened' "
                 "WHERE status = 'queued' AND day > ?", (follow_days(conn),))
    stale = (now() - timedelta(minutes=CLAIM_TIMEOUT_MIN)).strftime("%Y-%m-%d %H:%M:%S")
    conn.execute("UPDATE whatsapp_outbox SET status = 'queued', claimed_at = NULL WHERE status = 'sending' "
                 "AND claimed_at < ?", (stale,))
    # chat messages typed in the app: one that could not go the same day is not sent late
    conn.execute("UPDATE whatsapp_chat SET status = 'failed', error = 'WhatsApp was not connected that day' "
                 "WHERE status IN ('queued','sending') AND substr(created_at, 1, 10) < ?", (today,))
    conn.execute("UPDATE whatsapp_chat SET status = 'queued', claimed_at = NULL WHERE status = 'sending' "
                 "AND claimed_at < ?", (stale,))
    _tidy_files(conn)


# ------------------------------------------------------------------ pages' API
@bp.get("")
def list_followups():
    conn = get_db()
    today = today_str()
    _wake_sender()
    items = [e for e in _load(conn, today) if e["state"] in LISTED]
    unread = {r["phone"]: r["n"] for r in rows(conn, "SELECT phone, COUNT(*) AS n FROM whatsapp_chat WHERE "
                                                    "direction = 'in' AND read_at IS NULL GROUP BY phone")}
    for e in items:
        e["startable"] = _startable(e)
        e["unread"] = unread.get(e["wa"], 0) if e["wa"] else 0
    settings = get_settings(conn, active_company_id(conn))
    return jsonify(items=items, today=today, days=follow_days(conn),
                   sender=_public_status(conn), company_whatsapp=settings.get("whatsapp_number") or "")


def _public_status(conn):
    st = sender_status(conn)
    if g.user["role"] != "admin":
        st.pop("qr", None)
    return st


def _estimate(conn, eid):
    where, params = doc_scope("e")
    e = row(conn, f"SELECT e.* FROM estimates e WHERE e.id = ? AND e.is_deleted = 0 AND {where}", [eid] + params)
    if not e:
        raise ApiError("Estimate not found", 404)
    return e


def _check_open(e):
    if e["status"] != "open":
        raise ApiError("This estimate is already billed or cancelled — no follow-up needed", 409)
    if e["followup_stopped_at"]:
        raise ApiError("Follow-up is stopped for this estimate. Resume it first.", 409)


def _begin(conn, e, today, again=False):
    """Make sure the 7 days are running: a follow-up not started begins today (day 1). A finished one begins again
    only when `again` (its old days are cleared). Returns the estimate as it is now."""
    start = e["followup_start"]
    if start and plan_day(start, today):
        return e
    if start and not again:
        n = follow_days()
        raise ApiError(f"The {n}-day follow-up of this estimate is over. Tap Start again to send {n} more days.", 409)
    if start:
        conn.execute("DELETE FROM estimate_followups WHERE estimate_id = ?", (e["id"],))
        conn.execute("DELETE FROM whatsapp_outbox WHERE estimate_id = ?", (e["id"],))
    conn.execute("UPDATE estimates SET followup_start = ? WHERE id = ?", (today, e["id"]))
    return row(conn, "SELECT * FROM estimates WHERE id = ?", (e["id"],))


@bp.post("/<int:eid>/sent")
def mark_sent(eid):
    """Sent by hand: the day's message was opened in WhatsApp for sending — tick the day."""
    conn = get_db()
    today = today_str()
    lang = (request.get_json(silent=True) or {}).get("lang")
    with tx(conn):
        e = _estimate(conn, eid)
        _check_open(e)
        e = _begin(conn, e, today)
        d = plan_day(e["followup_start"], today)
        done = {r["day"]: r["sent_at"] for r in rows(conn, "SELECT day, sent_at FROM estimate_followups "
                                                            "WHERE estimate_id = ?", (eid,))}
        if d in done or any(at[:10] == today for at in done.values()):
            raise ApiError("Today's message is already sent to this customer", 409)
        if row(conn, "SELECT 1 AS x FROM whatsapp_outbox WHERE estimate_id = ? AND day = ? AND status IN "
                     "('queued','sending')", (eid, d)):
            raise ApiError("Today's message is already going automatically", 409)
        conn.execute("INSERT INTO estimate_followups(estimate_id, day, lang, sent_at, sent_by) VALUES (?,?,?,?,?)",
                     (eid, d, lang if lang in MESSAGES else None, now_str(), g.user["id"]))
        conn.execute("DELETE FROM whatsapp_outbox WHERE estimate_id = ? AND day = ? AND status = 'failed'", (eid, d))
        audit("followup_sent", "estimate", eid, f"WhatsApp follow-up day {d} of {follow_days()} for {e['number']} (by hand)",
              conn=conn)
    return jsonify(ok=True, day=d)


@bp.delete("/<int:eid>/sent")
def undo_sent(eid):
    """Not sent after all: untick today's message (only one ticked by hand)."""
    conn = get_db()
    with tx(conn):
        e = _estimate(conn, eid)
        f = row(conn, "SELECT id, day FROM estimate_followups WHERE estimate_id = ? AND substr(sent_at, 1, 10) = ?",
                (eid, today_str()))
        if not f:
            raise ApiError("No message was ticked today for this estimate", 404)
        if row(conn, "SELECT 1 AS x FROM whatsapp_outbox WHERE estimate_id = ? AND day = ? AND status = 'sent'",
               (eid, f["day"])):
            raise ApiError("This message was sent automatically — it cannot be unticked", 409)
        conn.execute("DELETE FROM estimate_followups WHERE id = ?", (f["id"],))
        audit("followup_undo", "estimate", eid, f"WhatsApp follow-up day {f['day']} unticked for {e['number']}",
              conn=conn)
    return jsonify(ok=True)


def _start_auto(conn, e, lang, today):
    e = _begin(conn, e, today, again=True)
    conn.execute("UPDATE estimates SET followup_auto_at = ?, followup_auto_by = ?, followup_lang = ? WHERE id = ?",
                 (now_str(), g.user["id"], lang, e["id"]))
    # a failed message of today is tried again
    conn.execute("DELETE FROM whatsapp_outbox WHERE estimate_id = ? AND status IN ('failed','cancelled') "
                 "AND substr(created_at, 1, 10) = ?", (e["id"], today))
    return queue_due(conn, today, only=[e["id"]], ignore_time=True)


@bp.post("/<int:eid>/auto")
def start_auto(eid):
    """Automatic follow-up for this customer: today's message goes now, the next days at the send time."""
    conn = get_db()
    today = today_str()
    lang = (request.get_json(silent=True) or {}).get("lang")
    lang = lang if lang in MESSAGES else "en"
    with tx(conn):
        e = _estimate(conn, eid)
        _check_open(e)
        c = row(conn, "SELECT whatsapp, phone FROM customers WHERE id = ?", (e["customer_id"],)) or {}
        if not whatsapp_number(c.get("whatsapp"), e["bill_phone"], c.get("phone")):
            raise ApiError("This customer has no mobile number. Add it to the estimate or the customer first.", 409)
        queued = _start_auto(conn, e, lang, today)
        audit("followup_auto", "estimate", eid, f"Automatic WhatsApp follow-up started for {e['number']}", conn=conn)
    return jsonify(ok=True, queued=queued, sender=_public_status(conn))


def _startable(e):
    """Has a start button in the list: not running by itself yet (or over / failed), and a mobile number to send to."""
    return e["state"] != "no_phone" and (e["state"] in ("finished", "failed", "not_started") or not e["auto"])


@bp.post("/auto-all")
def start_auto_all():
    """"Start all": the automatic follow-up for every customer in the list that is not running yet."""
    conn = get_db()
    today = today_str()
    lang = (request.get_json(silent=True) or {}).get("lang")
    lang = lang if lang in MESSAGES else "en"
    started = queued = 0
    with tx(conn):
        for x in _load(conn, today):
            if x["state"] not in LISTED or not _startable(x):
                continue
            e = _estimate(conn, x["id"])
            if e["status"] != "open" or e["followup_stopped_at"]:
                continue
            queued += _start_auto(conn, e, lang, today)
            started += 1
        if started:
            audit("followup_auto", "estimate", None, f"Automatic WhatsApp follow-up started for {started} customers "
                  "(Start all)", conn=conn)
    return jsonify(ok=True, started=started, queued=queued, sender=_public_status(conn))


@bp.post("/<int:eid>/manual")
def stop_auto(eid):
    """Back to sending by hand: no more automatic messages for this customer."""
    conn = get_db()
    with tx(conn):
        e = _estimate(conn, eid)
        conn.execute("UPDATE estimates SET followup_auto_at = NULL, followup_auto_by = NULL WHERE id = ?", (eid,))
        conn.execute("UPDATE whatsapp_outbox SET status = 'cancelled', error = 'Changed to sending by hand' "
                     "WHERE estimate_id = ? AND status = 'queued'", (eid,))
        audit("followup_manual", "estimate", eid, f"Automatic WhatsApp follow-up turned off for {e['number']}",
              conn=conn)
    return jsonify(ok=True)


@bp.post("/<int:eid>/stop")
def stop(eid):
    conn = get_db()
    with tx(conn):
        e = _estimate(conn, eid)
        conn.execute("UPDATE estimates SET followup_stopped_at = ?, followup_stopped_by = ? WHERE id = ?",
                     (now_str(), g.user["id"], eid))
        conn.execute("UPDATE whatsapp_outbox SET status = 'cancelled', error = 'Follow-up stopped' "
                     "WHERE estimate_id = ? AND status = 'queued'", (eid,))
        audit("followup_stop", "estimate", eid, f"WhatsApp follow-up stopped for {e['number']}", conn=conn)
    return jsonify(ok=True)


@bp.post("/<int:eid>/resume")
def resume(eid):
    conn = get_db()
    with tx(conn):
        e = _estimate(conn, eid)
        conn.execute("UPDATE estimates SET followup_stopped_at = NULL, followup_stopped_by = NULL WHERE id = ?", (eid,))
        audit("followup_resume", "estimate", eid, f"WhatsApp follow-up resumed for {e['number']}", conn=conn)
    return jsonify(ok=True)


# ------------------------------------------------------------------ WhatsApp sender: settings (admin and staff)
def _admin():
    if g.user["role"] != "admin":
        raise ApiError("Only the admin can do this", 403)


@bp.get("/sender")
def get_sender():
    """The WhatsApp card in Settings (admin) and in the staff Settings page: both may link the company number."""
    conn = get_db()
    _wake_sender(admin_view=True)
    st = sender_status(conn)
    if not st["ready"]:
        wa_service.qr_viewed()      # someone is looking at the QR code: the sender keeps it fresh
    st["company_whatsapp"] = get_settings(conn, active_company_id(conn)).get("whatsapp_number") or ""
    st["app_url"] = request.host_url.rstrip("/")     # what the sender on another computer connects to
    return jsonify(st)


@bp.post("/sender/key")
def new_sender_key():
    """A new key for the sender program (shown once; the old key stops working)."""
    _admin()
    conn = get_db()
    key = "wa_" + secrets.token_urlsafe(32)
    with tx(conn):
        _set(conn, "wa_sender_key", hashlib.sha256(key.encode()).hexdigest())
        audit("wa_sender_key", "settings", None, "New WhatsApp sender key made", conn=conn)
    return jsonify(key=key)


@bp.put("/sender")
def put_sender():
    """Send time and number of days: admin and staff. Unlinking the company number: admin only."""
    conn = get_db()
    data = request.get_json(silent=True) or {}
    if data.get("logout"):
        _admin()
    with tx(conn):
        if "send_time" in data:
            t = str(data["send_time"] or "")
            if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", t):
                raise ApiError("Choose a time such as 10:00", field="send_time")
            _set(conn, "wa_send_time", t)
        if "days" in data:
            try:
                n = int(str(data["days"]).strip())
            except ValueError:
                n = 0
            if not 1 <= n <= MAX_DAYS:
                raise ApiError(f"Choose between 1 and {MAX_DAYS} days", field="days")
            _set(conn, "wa_followup_days", str(n))
            g.pop("wa_days", None)
        if "send_time" in data or "days" in data:
            audit("wa_settings", "settings", None, f"WhatsApp follow-up: {follow_days(conn)} days, messages at "
                  f"{send_time(conn)}", conn=conn)
        if data.get("logout"):
            _set(conn, "wa_sender_command", "logout")
            audit("wa_sender_logout", "settings", None, "WhatsApp sender asked to unlink the number", conn=conn)
    return jsonify(sender_status(conn))


# ------------------------------------------------------------------ WhatsApp sender program's own API
@sender_bp.before_request
def sender_auth():
    key = request.headers.get("X-Sender-Key", "")
    want = _get(get_db(), "wa_sender_key")
    if wa_service.is_managed_key(current_app, key):
        return None     # the sender the app started itself
    if not key or not want or not secrets.compare_digest(hashlib.sha256(key.encode()).hexdigest(), want):
        raise ApiError("Wrong WhatsApp sender key", 401)


@sender_bp.post("/state")
def sender_state():
    """The sender reports how it is: qr (waiting to be linked, with the QR picture), connecting, open, logged_out."""
    conn = get_db()
    d = request.get_json(silent=True) or {}
    state = d.get("state") if d.get("state") in ("qr", "connecting", "open", "closed", "logged_out", "replaced") \
        else "closed"
    qr = d.get("qr") if state == "qr" and str(d.get("qr") or "").startswith("data:image/png;base64,") else None
    me = re.sub(r"\D", "", str(d.get("me") or ""))[:15]
    with tx(conn):
        _set(conn, "wa_sender_state", json.dumps({"state": state, "qr": qr, "me": me,
                                                  "name": str(d.get("name") or "")[:60]}))
        _set(conn, "wa_sender_seen", now_str())
        # not linked (any more): an "unlink" asked for earlier must not unlink the next phone that is linked
        if state in ("qr", "logged_out") and _get(conn, "wa_sender_command") == "logout":
            _set(conn, "wa_sender_command", "")
    # idle: nobody looks at the QR code, so the sender the app started can stop until it is opened again
    # (a sender on another computer is never told to stop: the app could not start it again)
    managed = wa_service.is_managed_key(current_app, request.headers.get("X-Sender-Key", ""))
    return jsonify(ok=True, idle=state == "qr" and managed and wa_service.qr_idle())


@sender_bp.get("/outbox")
def sender_outbox():
    """Messages to send now (at most 5 at a time); also tells the sender to unlink when asked in Settings."""
    global _last_queue
    conn = get_db()
    today = today_str()
    with tx(conn):
        _set(conn, "wa_sender_seen", now_str())
        if time.monotonic() - _last_queue >= QUEUE_EVERY_SECONDS or current_app.config.get("TESTING"):
            _last_queue = time.monotonic()
            _tidy_outbox(conn, today)
            queue_due(conn, today)
        # chat messages first (someone is waiting in the chat), then the follow-up messages
        chat = rows(conn, "SELECT id, phone, body, created_at, file_name FROM whatsapp_chat WHERE status = 'queued' "
                          "AND direction = 'out' ORDER BY id LIMIT 5")
        items = rows(conn, "SELECT id, phone, body, created_at FROM whatsapp_outbox WHERE status = 'queued' "
                           f"ORDER BY id LIMIT {5 - len(chat)}") if len(chat) < 5 else []
        for table, got in (("whatsapp_chat", chat), ("whatsapp_outbox", items)):
            if got:
                conn.execute(f"UPDATE {table} SET status = 'sending', claimed_at = ? WHERE id IN "
                             f"({','.join('?' * len(got))})", [now_str()] + [i["id"] for i in got])
        for c in chat:
            c["kind"] = "chat"
            if not c["file_name"]:
                c.pop("file_name")
        items = chat + items
        command = _get(conn, "wa_sender_command", "") or ""
        reads = _reads_due(conn)
    return jsonify(items=items, command=command, reads=reads)


@sender_bp.post("/result")
def sender_result():
    conn = get_db()
    d = request.get_json(silent=True) or {}
    try:
        mid = int(d.get("id") or 0)
    except (TypeError, ValueError):
        mid = 0
    if d.get("kind") == "chat":
        return _chat_result(conn, mid, d)
    wa_id = str(d.get("wa_id") or "")[:100] or None
    with tx(conn):
        m = row(conn, "SELECT * FROM whatsapp_outbox WHERE id = ?", (mid,))
        if not m:
            raise ApiError("No such message", 404)
        if m["status"] == "sent":
            pass  # told twice (the sender retries a report it was not sure arrived)
        elif d.get("ok"):
            conn.execute(f"UPDATE whatsapp_outbox SET status = 'sent', sent_at = ?, error = NULL, wa_id = ?, {ACK_ONE} "
                         "WHERE id = ?", (now_str(), wa_id, m["id"]))
            if wa_id:   # its echo from WhatsApp, if it came in first, is the same message
                conn.execute("DELETE FROM whatsapp_chat WHERE wa_id = ?", (wa_id,))
            conn.execute("INSERT INTO estimate_followups(estimate_id, day, lang, sent_at, sent_by) VALUES (?,?,?,?,?) "
                         "ON CONFLICT(estimate_id, day) DO NOTHING",
                         (m["estimate_id"], m["day"], m["lang"], now_str(), m["created_by"]))
            audit("followup_sent", "estimate", m["estimate_id"], f"WhatsApp follow-up day {m['day']} sent automatically",
                  conn=conn, user={"id": None, "username": "whatsapp-sender"})
        elif d.get("retry") and m["status"] == "sending":
            # WhatsApp dropped the connection: offer it again on the next round (old days are tidied away)
            conn.execute("UPDATE whatsapp_outbox SET status = 'queued', claimed_at = NULL WHERE id = ?", (m["id"],))
        elif m["status"] == "sending":
            err = str(d.get("error") or "Could not send")[:200]
            conn.execute("UPDATE whatsapp_outbox SET status = 'failed', error = ? WHERE id = ?", (err, m["id"]))
    return jsonify(ok=True)


# ------------------------------------------------------------------ ticks, like WhatsApp
# ack on a sent message: 0 not sent yet (clock), 1 sent = WhatsApp has it (✓), 2 delivered to the customer's phone (✓✓),
# 3 read by the customer (blue ✓✓). Only ever goes up. A customer who turned read receipts off stays at ✓✓, as in WhatsApp.
ACK_ONE = "ack = CASE WHEN ack < 1 THEN 1 ELSE ack END"
WA_STATUS_ACK = {2: 1, 3: 2, 4: 3, 5: 3}     # Baileys message status: SERVER_ACK, DELIVERY_ACK, READ, PLAYED
WA_STATUS_ERROR = 0


def _unix_time(v):
    try:
        return datetime.fromtimestamp(int(v), LOCAL_TZ).strftime("%Y-%m-%d %H:%M:%S")
    except (TypeError, ValueError, OverflowError, OSError):
        return now_str()


def _apply_receipt(conn, wa_id, status, at):
    """One receipt from WhatsApp for the message `wa_id`. Returns True when the app has that message."""
    found = False
    for table in ("whatsapp_chat", "whatsapp_outbox"):
        m = row(conn, f"SELECT * FROM {table} WHERE wa_id = ?", (wa_id,))
        if not m:
            continue
        found = True
        if table == "whatsapp_chat" and m["direction"] == "in":
            # the customer's message was read on the company phone itself: it is no longer new in the app either
            if status in (4, 5) and not m["read_at"]:
                conn.execute("UPDATE whatsapp_chat SET read_at = ?, receipt_at = COALESCE(receipt_at, ?) WHERE id = ?",
                             (at, at, m["id"]))
            continue
        if status == WA_STATUS_ERROR:
            if m["status"] == "sent" and (m["ack"] or 0) < 2:   # WhatsApp refused it after all
                conn.execute(f"UPDATE {table} SET status = 'failed', error = ? WHERE id = ?",
                             ("WhatsApp did not accept this message", m["id"]))
                if table == "whatsapp_outbox":      # the day is not sent: it shows "Could not send" with Try again
                    conn.execute("DELETE FROM estimate_followups WHERE estimate_id = ? AND day = ?",
                                 (m["estimate_id"], m["day"]))
            continue
        ack = WA_STATUS_ACK.get(status)
        if not ack or (m["ack"] or 0) >= ack:
            continue
        if m["status"] != "sent":
            continue    # its result is not in yet (the sender retries this receipt) or it failed
        conn.execute(f"UPDATE {table} SET ack = ?, delivered_at = COALESCE(delivered_at, ?), "
                     f"seen_at = CASE WHEN ? >= 3 THEN COALESCE(seen_at, ?) ELSE seen_at END WHERE id = ?",
                     (ack, at if ack >= 2 else None, ack, at, m["id"]))
    return found


@sender_bp.post("/receipts")
def sender_receipts():
    """WhatsApp's receipts, passed on by the sender: a message of ours was sent / delivered / read (its ticks),
    or a customer's message was read on the company phone. Answers which messages the app does not know (yet)."""
    conn = get_db()
    items = (request.get_json(silent=True) or {}).get("items") or []
    if not isinstance(items, list):
        raise ApiError("items must be a list")
    unknown = []
    with tx(conn):
        for it in items[:200]:
            if not isinstance(it, dict):
                continue
            wa_id = str(it.get("wa_id") or "")[:100]
            try:
                status = int(it.get("status"))
            except (TypeError, ValueError):
                continue
            if not wa_id or not (status == WA_STATUS_ERROR or status in WA_STATUS_ACK):
                continue
            if not _apply_receipt(conn, wa_id, status, _unix_time(it.get("at"))):
                unknown.append(wa_id)
    return jsonify(ok=True, unknown=unknown)


READ_RECEIPT_DAYS = 7      # a customer's message opened in the app later than this gets no blue ticks any more


def _reads_due(conn):
    """Customers' messages opened in the app whose blue ticks the customer has not been shown yet."""
    since = (now() - timedelta(days=READ_RECEIPT_DAYS)).strftime("%Y-%m-%d %H:%M:%S")
    return rows(conn, "SELECT id, wa_id, remote_jid AS jid FROM whatsapp_chat WHERE direction = 'in' AND read_at IS NOT "
                      "NULL AND receipt_at IS NULL AND remote_jid IS NOT NULL AND created_at >= ? ORDER BY id LIMIT 50",
                (since,))


@sender_bp.post("/reads")
def sender_reads():
    """The sender told WhatsApp these customers' messages were read (the customer now sees blue ticks)."""
    conn = get_db()
    ids = [int(i) for i in ((request.get_json(silent=True) or {}).get("ids") or []) if str(i).isdigit()][:200]
    if ids:
        with tx(conn):
            conn.execute(f"UPDATE whatsapp_chat SET receipt_at = ? WHERE direction = 'in' AND receipt_at IS NULL AND "
                         f"id IN ({','.join('?' * len(ids))})", [now_str()] + ids)
    return jsonify(ok=True)


def _chat_result(conn, mid, d):
    """The sender tells how a chat message typed in the app went."""
    wa_id = str(d.get("wa_id") or "")[:100] or None
    with tx(conn):
        m = row(conn, "SELECT * FROM whatsapp_chat WHERE id = ? AND direction = 'out'", (mid,))
        if not m:
            raise ApiError("No such message", 404)
        if m["status"] == "sent":
            pass
        elif d.get("ok"):
            if wa_id and row(conn, "SELECT 1 AS x FROM whatsapp_chat WHERE wa_id = ? AND id <> ?", (wa_id, mid)):
                conn.execute("DELETE FROM whatsapp_chat WHERE wa_id = ? AND id <> ?", (wa_id, mid))  # its echo
            conn.execute(f"UPDATE whatsapp_chat SET status = 'sent', sent_at = ?, error = NULL, wa_id = ?, {ACK_ONE} "
                         "WHERE id = ?", (now_str(), wa_id, mid))
            _drop_file(conn, mid)
        elif d.get("retry") and m["status"] == "sending":
            conn.execute("UPDATE whatsapp_chat SET status = 'queued', claimed_at = NULL WHERE id = ?", (mid,))
        elif m["status"] == "sending":
            conn.execute("UPDATE whatsapp_chat SET status = 'failed', error = ? WHERE id = ?",
                         (str(d.get("error") or "Could not send")[:200], mid))
            _drop_file(conn, mid)
    return jsonify(ok=True)


def _customer_phones(conn):
    """Every customer's WhatsApp number: only chats with customers are kept, never the phone's other chats."""
    out = set()
    for r in rows(conn, "SELECT whatsapp, phone FROM customers"):
        out.update(x for x in (whatsapp_number(r["whatsapp"]), whatsapp_number(r["phone"])) if x)
    for r in rows(conn, "SELECT DISTINCT bill_phone FROM estimates WHERE is_deleted = 0 AND bill_phone IS NOT NULL"):
        n = whatsapp_number(r["bill_phone"])
        if n:
            out.add(n)
    return out


@sender_bp.post("/incoming")
def sender_incoming():
    """A WhatsApp message in a customer's chat: their reply (in), or one typed on the company phone itself (out)."""
    conn = get_db()
    d = request.get_json(silent=True) or {}
    phone = whatsapp_number(d.get("phone"))
    body = str(d.get("body") or "").strip()[:4000]
    wa_id = str(d.get("wa_id") or "")[:100]
    if not phone or not body or not wa_id:
        raise ApiError("Message needs a phone, a text and an id")
    if phone not in _customer_phones(conn):
        return jsonify(ok=True, kept=False)      # not a customer: not stored
    if row(conn, "SELECT 1 AS x FROM whatsapp_outbox WHERE wa_id = ?", (wa_id,)):
        return jsonify(ok=True, kept=False)      # the echo of a follow-up message the sender sent
    at = _unix_time(d.get("at"))
    out = bool(d.get("from_me"))
    jid = str(d.get("jid") or "")[:120]
    jid = jid if not out and re.fullmatch(r"[\w.:-]+@(s\.whatsapp\.net|lid)", jid) else None
    with tx(conn):
        cur = conn.execute("INSERT INTO whatsapp_chat(phone, direction, body, status, wa_id, created_at, sent_at, ack, "
                           "remote_jid) VALUES (?,?,?,'sent',?,?,?,?,?) ON CONFLICT(wa_id) DO NOTHING",
                           (phone, "out" if out else "in", body, wa_id, at, at if out else None, 1 if out else 0, jid))
    return jsonify(ok=True, kept=bool(cur.rowcount))


# ------------------------------------------------------------------ one-to-one chat with a customer (pages' API)
def _chat_estimate(conn, eid):
    e = _estimate(conn, eid)
    c = row(conn, "SELECT whatsapp, phone FROM customers WHERE id = ?", (e["customer_id"],)) or {}
    return e, whatsapp_number(c.get("whatsapp"), e["bill_phone"], c.get("phone"))


def _ticks(m):
    """The ticks of a sent message: 0 waiting (clock), 1 sent ✓, 2 delivered ✓✓, 3 read (blue ✓✓)."""
    ack = m["ack"] or 0
    if m["status"] == "sent":
        ack = max(ack, 1)
    elif m["status"] in ("queued", "sending"):
        ack = 0
    return {"ack": ack, "delivered_at": m["delivered_at"], "seen_at": m["seen_at"]}


@bp.get("/<int:eid>/chat")
def get_chat(eid):
    """The conversation with this estimate's customer: follow-up messages, messages typed here, and their replies."""
    conn = get_db()
    e, wa = _chat_estimate(conn, eid)
    items = []
    if wa:
        for m in rows(conn, "SELECT o.id, o.day, o.body, o.status, o.error, o.created_at, o.sent_at, o.ack, "
                            "o.delivered_at, o.seen_at, e.number FROM whatsapp_outbox o JOIN estimates e ON e.id = o.estimate_id "
                            "WHERE o.phone = ? AND o.status <> 'cancelled'", (wa,)):
            items.append({"id": f"f{m['id']}", "dir": "out", "kind": "followup", "body": m["body"],
                          "status": m["status"], "error": m["error"], "at": m["sent_at"] or m["created_at"],
                          "note": f"Follow-up day {m['day']} · {m['number']}", **_ticks(m)})
        for m in rows(conn, "SELECT c.id, c.direction, c.body, c.status, c.error, c.created_at, c.sent_at, c.ack, "
                            "c.delivered_at, c.seen_at, c.file_name, u.full_name FROM whatsapp_chat c LEFT JOIN users u ON u.id = c.created_by "
                            "WHERE c.phone = ? AND c.status <> 'cancelled'", (wa,)):
            items.append({"id": f"c{m['id']}", "dir": m["direction"], "kind": "chat", "body": m["body"],
                          "status": m["status"], "error": m["error"], "at": m["sent_at"] or m["created_at"],
                          "note": m["full_name"] or ("From the phone" if m["direction"] == "out" else ""),
                          "file_name": m["file_name"],
                          **(_ticks(m) if m["direction"] == "out" else {})})
        items.sort(key=lambda x: (x["at"] or "", x["id"]))
        with tx(conn):
            conn.execute("UPDATE whatsapp_chat SET read_at = ? WHERE phone = ? AND direction = 'in' AND read_at IS NULL",
                         (now_str(), wa))
    return jsonify(wa=wa, items=items[-300:], sender=_public_status(conn))


@bp.post("/<int:eid>/chat")
def send_chat(eid):
    """A message typed in the chat: the WhatsApp sender sends it within seconds."""
    conn = get_db()
    body = str((request.get_json(silent=True) or {}).get("body") or "").strip()
    if not body:
        raise ApiError("Type a message first", field="body")
    if len(body) > 2000:
        raise ApiError("Keep the message under 2000 letters", field="body")
    with tx(conn):
        e, wa = _chat_estimate(conn, eid)
        if not wa:
            raise ApiError("This customer has no mobile number. Add it to the estimate or the customer first.", 409)
        conn.execute("INSERT INTO whatsapp_chat(phone, direction, body, status, estimate_id, created_by, created_at) "
                     "VALUES (?, 'out', ?, 'queued', ?, ?, ?)", (wa, body, eid, g.user["id"], now_str()))
        audit("whatsapp_chat", "estimate", eid, f"WhatsApp message to the customer of {e['number']}", conn=conn)
    return jsonify(ok=True, sender=_public_status(conn))


# ------------------------------------------------------------------ an estimate / invoice PDF straight to the customer
# With the company WhatsApp connected, "Send on WhatsApp" on a document sends the PDF itself (with the message as its
# caption) from the company number: no wa.me page, no downloading and attaching by hand. The PDF is made when the
# button is pressed (with the user's own rights to see the document) and kept in the database until it is sent (not on
# disk: on Vercel each request may run on another machine, and its disk is wiped).
DOC_KINDS = ("estimate", "invoice")
FILE_KEEP_HOURS = 30


def _files_dir():
    return wa_service._instance(current_app) / "wa_files"


def _file_path(cid):
    return _files_dir() / f"c{int(cid)}.pdf"


def _drop_file(conn, cid):
    conn.execute("UPDATE whatsapp_chat SET file_data = NULL WHERE id = ?", (cid,))
    try:
        os.remove(_file_path(cid))      # left by an older version of the app
    except OSError:
        pass


def _tidy_files(conn):
    """PDFs whose message is sent, failed or gone (and any left over for over a day)."""
    old_day = (now() - timedelta(hours=FILE_KEEP_HOURS)).strftime("%Y-%m-%d %H:%M:%S")
    conn.execute("UPDATE whatsapp_chat SET file_data = NULL WHERE file_data IS NOT NULL AND "
                 "(status NOT IN ('queued','sending') OR created_at < ?)", (old_day,))
    folder = _files_dir()      # PDFs an older version of the app kept on disk
    try:
        names = os.listdir(folder)
    except OSError:
        return
    waiting = {r["id"] for r in rows(conn, "SELECT id FROM whatsapp_chat WHERE status IN ('queued','sending') AND "
                                           "file_name IS NOT NULL")}
    old = time.time() - FILE_KEEP_HOURS * 3600
    settled = time.time() - 600     # a file just written may belong to a message not saved yet: left alone
    for n in names:
        m = re.fullmatch(r"c(\d+)\.pdf", n)
        p = folder / n
        try:
            mtime = p.stat().st_mtime
            if mtime < old or (mtime < settled and (not m or int(m.group(1)) not in waiting)):
                os.remove(p)
        except OSError:
            pass


@bp.get("/wa-status")
def wa_status():
    """Is the company WhatsApp connected right now (documents can then go straight from the app)?"""
    conn = get_db()
    _wake_sender()
    st = sender_status(conn)
    return jsonify(ready=st["ready"], state=st["state"], me=st["me"])


@bp.post("/send-doc")
def send_doc():
    """Send an estimate / invoice PDF with a message to the customer from the company WhatsApp."""
    from .api_core import document_file    # (api_core is loaded by then; imported here to keep the modules apart)
    conn = get_db()
    d = request.get_json(silent=True) or {}
    kind = d.get("kind")
    try:
        doc_id = int(d.get("id"))
    except (TypeError, ValueError):
        doc_id = 0
    if kind not in DOC_KINDS or doc_id <= 0:
        raise ApiError("Unknown document", 404)
    phone = whatsapp_number(d.get("phone"))
    if not phone:
        raise ApiError("Enter the customer's 10-digit WhatsApp number", field="wa_phone")
    body = str(d.get("body") or "").strip()
    if len(body) > 1000:
        raise ApiError("Keep the message under 1000 letters", field="wa_text")
    data, name = document_file(conn, kind, doc_id)     # 404 when this user may not see the document
    if not sender_status(conn)["ready"]:
        raise ApiError("The company WhatsApp is not connected. Connect it in Settings → WhatsApp, or use "
                       "“Open chat + download PDF”.", 409)
    eid = doc_id if kind == "estimate" else None
    with tx(conn):      # the PDF is saved with the message, so the sender never sees one without the other
        cid = conn.execute("INSERT INTO whatsapp_chat(phone, direction, body, status, estimate_id, created_by, "
                           "created_at, file_name, file_ref, file_data) VALUES (?, 'out', ?, 'queued', ?, ?, ?, ?, ?, ?)",
                           (phone, body, eid, g.user["id"], now_str(), name, f"{kind}:{doc_id}",
                            base64.b64encode(data).decode("ascii"))).lastrowid
        audit("whatsapp_doc", kind, doc_id, f"{name} sent on WhatsApp to +{phone}", conn=conn)
    _wake_sender()
    return jsonify(ok=True, id=cid, phone=phone, file_name=name)


@bp.get("/messages/<int:cid>")
def message_status(cid):
    """How a message sent from the app is going (its ticks), for the one who sent it (or the admin)."""
    conn = get_db()
    m = row(conn, "SELECT id, status, error, ack, delivered_at, seen_at, created_by FROM whatsapp_chat "
                  "WHERE id = ? AND direction = 'out'", (cid,))
    if not m or (m["created_by"] != g.user["id"] and g.user["role"] != "admin"):
        raise ApiError("Message not found", 404)
    t = _ticks(m)
    return jsonify(id=m["id"], status=m["status"], error=m["error"], ready=sender_status(conn)["ready"], **t)


@sender_bp.get("/file/<int:cid>")
def sender_file(cid):
    """The PDF of a queued chat message, for the sender to attach."""
    conn = get_db()
    m = row(conn, "SELECT id, file_name, file_data FROM whatsapp_chat WHERE id = ? AND direction = 'out' AND status IN "
                  "('queued','sending') AND file_name IS NOT NULL", (cid,))
    data = None
    if m and m["file_data"]:
        data = base64.b64decode(m["file_data"])
    elif m:
        try:
            data = _file_path(cid).read_bytes()     # queued by an older version of the app
        except OSError:
            data = None
    if not data:
        raise ApiError("The PDF of this message is not there any more", 404)
    return Response(data, mimetype="application/pdf", headers={"Cache-Control": "no-store"})
