"""AI assistant: turns natural speech / typed text into structured estimate data.

Works fully offline with a rule-based parser that knows the live catalogue
(products, variants, options, Tamil names and keywords). If ANTHROPIC_API_KEY is set
and AI_ASSISTANT_MODE=llm, an LLM is asked first and its answer is validated against
the catalogue; any failure silently falls back to the rule-based parser.
Nothing here ever saves data — the UI always asks the user to confirm.
"""
import json
import math
import os
import re
import urllib.request

from .db import rows
from .settings_store import get_settings
from .tamil import order_words
from .util import GSTIN_RE, gstin_checksum_char, model_key

# ------------------------------------------------------------------ number words
SMALL = {"zero": 0, "oh": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7,
         "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14,
         "fifteen": 15, "sixteen": 16, "seventeen": 17, "eighteen": 18, "nineteen": 19, "a": None,
         # Tamil (script + common transliteration)
         "ஒன்று": 1, "ஒரு": 1, "இரண்டு": 2, "ரெண்டு": 2, "மூன்று": 3, "நான்கு": 4, "நாலு": 4, "ஐந்து": 5, "அஞ்சு": 5,
         "ஆறு": 6, "ஏழு": 7, "எட்டு": 8, "ஒன்பது": 9, "பத்து": 10, "onnu": 1, "rendu": 2, "moonu": 3, "naalu": 4,
         "anju": 5, "aaru": 6, "ezhu": 7, "ettu": 8, "onbathu": 9, "pathu": 10}
TENS = {"twenty": 20, "thirty": 30, "forty": 40, "fourty": 40, "fifty": 50, "sixty": 60, "seventy": 70,
        "eighty": 80, "ninety": 90}
SCALES = {"hundred": 100, "thousand": 1000, "lakh": 100000, "lakhs": 100000, "lac": 100000, "lacs": 100000,
          "crore": 10000000, "crores": 10000000, "நூறு": 100, "ஆயிரம்": 1000}
NUMWORDS = {k for k, v in SMALL.items() if v is not None} | set(TENS) | set(SCALES)


def _fmt(n):
    return str(int(n)) if float(n).is_integer() else f"{n:g}"


def words_to_numbers(text):
    """'two thousand five hundred' -> 2500, 'eight by four' -> '8 by 4', 'double five' -> 55."""
    toks = text.split()
    out, i = [], 0

    def isnum(w):
        return re.fullmatch(r"\d+(\.\d+)?", w) is not None

    while i < len(toks):
        t = toks[i]
        nxt = toks[i + 1] if i + 1 < len(toks) else ""
        if t in ("double", "triple") and SMALL.get(nxt) is not None and SMALL[nxt] < 10:
            out.append(str(SMALL[nxt]) * (2 if t == "double" else 3))
            i += 2
            continue
        if t in NUMWORDS or (isnum(t) and nxt in SCALES):
            total, current, used, j = 0.0, 0.0, False, i
            while j < len(toks):
                w = toks[j]
                w_next = toks[j + 1] if j + 1 < len(toks) else ""
                fresh = not used or (current == 0 and total > 0)
                if isnum(w) and not used and w_next in SCALES:
                    current = float(w)
                elif SMALL.get(w) is not None:
                    v = SMALL[w]
                    if fresh:
                        current += v
                    elif current >= 20 and current % 10 == 0 and current % 100 != 0 and v < 10:
                        current += v
                    elif current >= 100 and current % 100 == 0:
                        current += v
                    else:
                        break
                elif w in TENS:
                    if fresh or (current >= 100 and current % 100 == 0):
                        current += TENS[w]
                    else:
                        break
                elif w in SCALES:
                    if SCALES[w] == 100:
                        current = (current or 1) * 100
                    else:
                        total += (current or 1) * SCALES[w]
                        current = 0
                elif w == "and" and used and (w_next in NUMWORDS or w_next in ("a", "half")):
                    j += 1
                    continue
                elif w == "a" and used and w_next == "half":
                    j += 1
                    continue
                elif w == "half" and used:
                    current += 0.5
                    j += 1
                    break
                elif w == "point" and used and (w_next.isdigit() or SMALL.get(w_next) is not None):
                    dec, k = "", j + 1
                    while k < len(toks) and (toks[k].isdigit() or (SMALL.get(toks[k]) is not None
                                                                    and SMALL[toks[k]] < 10)):
                        dec += toks[k] if toks[k].isdigit() else str(SMALL[toks[k]])
                        k += 1
                    current = float(f"{int(current)}.{dec}")
                    j = k
                    break
                else:
                    break
                used = True
                j += 1
            if used:
                out.append(_fmt(total + current))
                i = j
                continue
        out.append("0.5" if t == "half" else t)
        i += 1
    return " ".join(out)


# ------------------------------------------------------------------ normalisation
SYNONYMS = {
    "ply": "plywood", "plywoods": "plywood", "plyboard": "plywood", "doors": "door", "windows": "window",
    "aluminum": "aluminium", "alu": "aluminium", "alluminium": "aluminium", "teakwood": "teak", "sheets": "sheet",
    "pieces": "piece", "frames": "frame", "kitchens": "kitchen", "wardrobes": "wardrobe", "boards": "board",
    "sheeps": "sheet", "flash": "flush",  # how the speech engine often writes "sheets" and "flush" in an Indian accent
    "laminates": "laminate", "veneers": "veneer", "upvc": "upvc", "transportation": "transport",
    "labor": "labour", "installing": "installation", "install": "installation", "planning": "planing",
    "mahagony": "mahogany", "meranthi": "meranti", "padak": "padauk", "thekku": "teak", "flexible": "flexi",
    "தேக்கு": "teak", "கதவு": "door", "ஜன்னல்": "window", "பிளைவுட்": "plywood", "ப்ளைவுட்": "plywood",
    "டோர்": "door", "சீட்": "sheet",
}
PHRASES = [(r"\bwater\s*proof\b", "waterproof"), (r"\bply\s*wood\b", "plywood"), (r"\bu\s*p\s*v\s*c\b", "upvc"),
           (r"\bp\s*v\s*c\b", "pvc"), (r"\bm\s*d\s*f\b", "mdf"), (r"\bw\s*p\s*c\b", "wpc"), (r"\bb\s*w\s*p\b", "bwp"),
           (r"\bt\s*v\b", "tv"), (r"\bpre\s*lam\b", "prelam"), (r"\brubber\s*wood\b", "rubberwood"),
           (r"\bfilm\s*faced\b", "film faced"), (r"\btilt\s*(and|&|n)\s*turn\b", "tilt turn"),
           (r"\bglass\s*to\s*glass\b", "glass to glass"), (r"\bmilli\s*met(er|re)s?\b|\bmil\b|\bmm\b", "mm"),
           (r"(\d)\s*mm\b", r"\1 mm"), (r"\binches\b|\binch\b|\"", " inch "), (r"\bfeet\b|\bfoot\b|\bft\b|அடி|\badi\b",
                                                                                 " feet "),
           (r"(\d)\s*(?:x|×|\*|by|into|cross)\s*(\d)", r"\1 x \2"), (r"\brupees?\b|\brs\.?|₹|ரூபாய்", " rupees "),
           (r"\bper\s*cent\b|%|சதவீதம்", " percent "), (r"\bsq\.?\s*ft\b|\bsquare\s*feet\b", " sqft "),
           (r"\bloading\s*(and|&|/)?\s*unloading\b", "loading unloading"),
           (r"மாடல்|மாடல", " model "), (r"நம்பர்", " number "), (r"\bmodal\b", "model")]
STOP = {"the", "of", "for", "with", "to", "a", "an", "is", "please", "want", "need", "give", "me", "some", "add",
        "i", "we", "and", "in", "on", "at", "size", "sized", "type", "quality", "number", "nos", "no", "piece", "pcs",
        "sheet", "feet", "inch", "mm", "x", "rupees", "rate", "price", "each", "per", "total", "wood"}
QTY_UNITS = r"(sheet|sheets|sheeps|nos|numbers?|pieces?|pcs|doors?|windows?|units?|sets?|planks?|logs?|trips?|days?|" \
            r"hours?|loads?|frames?|kitchens?|wardrobes?|boards?|lengths?)"
# non-capturing, so re.split() never returns the unit words themselves
ITEM_START = re.compile(r"(?=\b\d+(?:\.\d+)?\s+" + QTY_UNITS.replace("(", "(?:", 1) + r"\b)")
# "ten" in an Indian accent is often written "then" / "than": a count when "sheets", "nos", "pieces" … follows
# ("then sheets of 18 mm plywood" = 10 sheets; "plywood and then doors", "tin sheets" are left alone)
TEN_HEARD = re.compile(r"(?<!\band )\b(?:then|than|den) "
                       r"(?=(?:sheets|sheeps|nos|numbers?|pieces?|pcs|pc|units|sets|bundles|lengths)\b)")
SERVICE_CUES = r"(transport|loading unloading|loading|unloading|labour|installation|cutting|planing|discount|note|notes)"


def normalize(text):
    t = " " + (text or "").lower().replace("\n", " , ") + " "
    t = re.sub(r"(?<=\d),(?=\d{3})", "", t)  # 1,200 -> 1200
    t = re.sub(r"[“”‘’]", "", t)
    t = re.sub(r"\s*([,;])\s*", r" \1 ", t)  # "two, five" -> "two , five" so number words are seen
    t = TEN_HEARD.sub("10 ", order_words(re.sub(r"\s+", " ", t).strip()))  # Tamil numbers and shop words -> English
    t = words_to_numbers(t)
    for pat, rep in PHRASES:
        t = re.sub(pat, rep, t)
    t = re.sub(r"\s+", " ", t).strip()
    return t


def tokens(text):
    out = []
    for tk in re.findall(r"[a-z஀-௿]+|\d+(?:\.\d+)?", text.lower()):
        out.append(SYNONYMS.get(tk, tk))
    return out


def lev(a, b, limit=2):
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


# ------------------------------------------------------------------ catalogue index
class Catalogue:
    def __init__(self, conn):
        prods = rows(conn, """SELECT p.*, c.name AS category, c.kind FROM products p JOIN categories c
                              ON c.id = p.category_id WHERE p.is_active = 1 AND c.is_active = 1""")
        variants = rows(conn, "SELECT * FROM variants WHERE is_active = 1 ORDER BY sort_order, id")
        by = {}
        for v in variants:
            by.setdefault(v["product_id"], []).append(v)
        self.products = []
        self.by_model = {}
        df = {}
        for p in prods:
            if p.get("model_no") and model_key(p["model_no"]):
                self.by_model[model_key(p["model_no"])] = p
            p["options"] = json.loads(p["options_json"] or "{}")
            p["variants"] = by.get(p["id"], [])
            name_toks = [t for t in tokens(p["name"]) if t not in STOP or t in ("door", "window")]
            extra = tokens(" ".join(filter(None, [p["keywords"], p["name_ta"]])))
            p["name_tokens"] = set(name_toks)
            p["all_tokens"] = set(name_toks) | {t for t in extra if t not in STOP}
            self.products.append(p)
            for t in p["all_tokens"]:
                df[t] = df.get(t, 0) + 1
        n = max(1, len(self.products))
        self.idf = {t: math.log(1 + n / c) for t, c in df.items()}
        self.vocab = set(df)

    def _match_token(self, tk):
        if tk in self.vocab:
            return tk, 1.0
        if len(tk) >= 5:
            best = None
            for v in self.vocab:
                if len(v) >= 5 and v[0] == tk[0]:
                    d = lev(tk, v, 2)
                    lim = 1 if len(tk) < 8 else 2
                    if d <= lim and (best is None or d < best[1]):
                        best = (v, d)
            if best:
                return best[0], 0.75
        return None, 0

    def find_model(self, seg):
        """Looks for a spoken model number. Returns (product, model_text, text_without_it); product is None
        when the word "model" was said but no product has that number. Returns None when nothing was found."""
        cue = re.search(MODEL_CUE, seg)
        if not self.by_model and not cue:
            return None
        base = cue.end() if cue else 0
        toks = list(re.finditer(r"[0-9a-z][0-9a-z./-]*", seg[base:]))
        # after the word "model" the number starts right away; without it, try every position but only
        # accept models that mix letters and digits, so quantities like "10 sheets" are never taken for one
        starts = [0] if cue else range(len(toks))
        for i in starts:
            for n in range(min(5, len(toks) - i), 0, -1):
                key = model_key("".join(t.group(0) for t in toks[i:i + n]))
                p = self.by_model.get(key)
                if p and (cue or (len(key) >= 3 and re.search(r"[a-z]", key) and re.search(r"\d", key))):
                    a = cue.start() if cue else base + toks[i].start()
                    b = base + toks[i + n - 1].end()
                    return p, p["model_no"], seg[:a] + " " + seg[b:]
        if cue and toks:
            # "model ..." was said but it is not in the product list
            run = [toks[0]]
            for t in toks[1:4]:
                if re.fullmatch(QTY_UNITS + r"|x|mm|inch|feet|rupees|sqft", t.group(0)) or \
                        re.search(r"[a-z]{4,}", t.group(0)):
                    break
                run.append(t)
            spoken = " ".join(t.group(0) for t in run).upper()
            return None, spoken, seg[:cue.start()] + " " + seg[base + run[-1].end():]
        return None

    def match(self, seg_tokens):
        matched = {}
        for tk in seg_tokens:
            if tk in STOP or tk.replace(".", "").isdigit():
                continue
            m, w = self._match_token(tk)
            if m:
                matched[m] = max(matched.get(m, 0), w)
        scored = []
        for p in self.products:
            hit = [t for t in p["all_tokens"] if t in matched]
            if not hit:
                continue
            score = sum(self.idf[t] * matched[t] for t in hit)
            cover = len(p["name_tokens"] & set(hit)) / max(1, len(p["name_tokens"]))
            scored.append((score + cover * 1.5, p, hit))
        scored.sort(key=lambda x: -x[0])
        return scored


# ------------------------------------------------------------------ field extraction
NUM = r"(\d+(?:\.\d+)?)"
FIELD_STOP = r"(?=\b(?:phone|mobile|cell|contact|number|whatsapp|address|gst|gstin|email|city|customer|name|" \
             r"items?|products?|need|needs|wants?|order|add|and|model)\b|[,.;]|\d|$)"
MODEL_CUE = r"\bmodel\s*(?:number|num|no|code|#)?\.?\s*(?:is|:)?\s*"
# customer ID digits: "0 0 0 1 2" (spoken one by one) or "12"
ID_DIGITS = r"(\d(?:\s\d(?!\d))+|\d+)"


def _take(text, m):
    return text[:m.start()] + " " + text[m.end():]


def _prefix_re(prefix):
    """'STM-C-' -> regex accepting 'stm c', 'stmc', 's t m c', 'stm-c-'."""
    chars = re.sub(r"[^0-9a-z]", "", (prefix or "").lower())
    return r"[\s.-]*".join(re.escape(ch) for ch in chars) if chars else None


def extract_customer_code(text, prefix=""):
    """Spoken customer ID: 'customer id 12', 'customer code stm c 0 0 0 1 2', 'STM-C-00012'."""
    pre = _prefix_re(prefix)
    pats = [r"\b(?:customer|client|party)\s*(?:i\s?d|code|number|no)\.?\s*(?:is|:)?\s*"
            + (f"(?:{pre})?" if pre else "") + r"[\s.-]*" + ID_DIGITS + r"(?![\d.])"]
    if pre:
        pats.append(r"\b" + pre + r"[\s.-]*" + ID_DIGITS + r"(?![\d.])")
    for pat in pats:
        m = re.search(pat, text)
        if m:
            digits = re.sub(r"\D", "", m.group(1))
            if 0 < len(digits) < 10 and int(digits) > 0:  # 10 digits is a phone number, not an ID
                return int(digits), _take(text, m)
    return None, text


def extract_customer(text, prefix=""):
    cust = {}
    code_no, text = extract_customer_code(text, prefix)
    if code_no:
        cust["code_number"] = code_no
    # GSTIN (allow spaces between characters)
    m = re.search(r"\b(\d\s?\d\s?(?:[a-z]\s?){5}(?:\d\s?){4}[a-z]\s?[0-9a-z]\s?z\s?[0-9a-z])\b", text)
    if m:
        g = re.sub(r"\s", "", m.group(1)).upper()
        if GSTIN_RE.match(g):
            cust["gstin"] = g
            if gstin_checksum_char(g[:14]) != g[14]:
                cust["gstin_warning"] = "GSTIN check digit looks wrong — please verify"
            text = _take(text, m)
    m = re.search(r"\b[\w.+-]+@[\w-]+\.[\w.]+\b", text)
    if m:
        cust["email"] = m.group(0)
        text = _take(text, m)
    # phone numbers: digits possibly split by spaces ("98422 12578")
    for key in ("whatsapp", "phone"):
        kw = r"whatsapp(?:\s*number)?" if key == "whatsapp" else r"(?:phone|mobile|cell|contact)(?:\s*(?:number|no))?"
        m = re.search(r"\b" + kw + r"\s*(?:is|:)?\s*((?:\+?91[\s-]?)?[6-9](?:[\s-]?\d){9})(?![\d.])", text)
        if m:
            digits = re.sub(r"\D", "", m.group(1))
            if len(digits) == 12 and digits.startswith("91"):
                digits = digits[2:]
            if len(digits) >= 10:
                cust[key] = digits[-10:]
                text = text[:m.start()] + " " + text[m.start(1) + len(m.group(1)):]
    if "phone" not in cust:
        m = re.search(r"(?<![\d.])((?:[6-9])(?:\s?\d){9})(?![\d.])", text)
        if m:
            cust["phone"] = re.sub(r"\D", "", m.group(1))
            text = _take(text, m)
    if re.search(r"\bwhatsapp\s*(?:is\s*)?(?:same|also)\b", text) and cust.get("phone"):
        cust["whatsapp"] = cust["phone"]
        text = re.sub(r"\bwhatsapp\s*(?:is\s*)?(?:same|also)\b", " ", text)
    m = re.search(r"\b(?:customer|client|party)\s*(?:name)?\s*(?:is|:)?\s+((?:mr|mrs|ms|dr)?\.?\s*[a-z஀-௿]"
                  r"[a-z஀-௿.]*(?:\s+[a-z஀-௿][a-z஀-௿.]*){0,4}?)\s*" + FIELD_STOP, text)
    if not m:
        m = re.search(r"\bname\s*(?:is|:)?\s+([a-z஀-௿][a-z஀-௿.]*(?:\s+[a-z஀-௿]"
                      r"[a-z஀-௿.]*){0,4}?)\s*" + FIELD_STOP, text)
    if m:
        name = re.sub(r"\s+", " ", m.group(1)).strip(" .")
        if name and name not in ("is", "name"):
            cust["name"] = " ".join(w.capitalize() if w.isascii() else w for w in name.split())
            text = _take(text, m)
    m = re.search(r"\baddress\s*(?:is|:)?\s+(.+?)(?=\b(?:phone|mobile|gst|gstin|email|city|customer|name|items?|"
                  r"products?|need|wants?|order|model)\b|\b\d+(?:\.\d+)?\s+" + QTY_UNITS + r"\b|[;]|$)", text)
    if m:
        addr = m.group(1).strip(" ,.")
        if addr:
            cust["address"] = addr.title()
            text = _take(text, m)
    m = re.search(r"\bcity\s*(?:is|:)?\s+([a-z]+(?:\s[a-z]+)?)\b", text)
    if m:
        cust["city"] = m.group(1).title()
        text = _take(text, m)
    return cust, text


def extract_discount(text):
    m = re.search(r"\b(?:discount|less)\s*(?:of)?\s*" + NUM + r"\s*percent\b", text)
    if m:
        return {"type": "percent", "value": float(m.group(1))}, _take(text, m)
    m = re.search(r"\b(?:discount|less)\s*(?:of)?\s*(?:rupees\s*)?" + NUM + r"(?:\s*rupees)?\b", text)
    if m:
        return {"type": "amount", "value": float(m.group(1))}, _take(text, m)
    return None, text


def extract_notes(text):
    m = re.search(r"\b(?:note|notes|remark|remarks)\s*(?:is|:|-)?\s+(.+)$", text)
    if m:
        return m.group(1).strip(" ,."), text[:m.start()]
    return "", text


def split_segments(text):
    parts = re.split(r"\s*(?:[,;]|\band\b|\balso\b|\bplus\b|\bthen\b|\bnext\b|\. )\s*", text)
    segs = []
    for p in parts:
        p = p.strip(" .")
        if not p:
            continue
        # a new "<n> <unit>" starts a new item; service cue words start a new item too
        sub = [s for s in ITEM_START.split(p) if s and s.strip()]
        for s in sub:
            for s2 in re.split(r"(?=\b" + SERVICE_CUES + r"\b)(?<!loading )", s):
                if s2 and not re.fullmatch(SERVICE_CUES, s2) and s2.strip():
                    segs.append(s2.strip())
    # re-join pieces that only hold numbers / units with the previous segment ("8 x 4", "500 rupees")
    merged = []
    for s in segs:
        if merged and not re.search(r"[a-z஀-௿]{3,}", re.sub(r"\b(?:x|mm|inch|feet|rupees|percent|sqft)\b|"
                                                                      + QTY_UNITS, "", s)):
            merged[-1] = merged[-1] + " " + s
        else:
            merged.append(s)
    return merged


def _norm_variant(name):
    v = normalize(name)
    return v


def new_item(p, confidence="high", alts=(), seg="", matched_by="name"):
    return {"product_id": p["id"], "name": p["name"], "category": p["category"], "kind": p["kind"],
            "pricing_basis": p["pricing_basis"], "unit": p["unit"], "variant_id": None, "variant_name": None,
            "qty": None, "length": None, "width": None, "thickness": None, "rate": None, "specs": {},
            "confidence": confidence, "alternatives": list(alts), "source_text": seg, "assumed": [],
            "model_no": p.get("model_no"), "matched_by": matched_by,
            "price_set": p["price"] is not None or p["max_price"] is not None or
            any(v["price"] is not None or v["max_price"] is not None for v in p["variants"])}


# words that are never a customer name
SEARCH_SKIP = {"customer", "customers", "client", "party", "name", "phone", "mobile", "cell", "contact", "number",
               "whatsapp", "address", "city", "gst", "gstin", "email", "model", "code", "discount", "less", "note",
               "notes", "remark", "remarks", "percent", "sqft", "same", "also", "plus", "then", "next", "show",
               "list", "find", "search", "get", "bring", "all", "any", "details", "detail", "item", "items",
               "product", "products", "order", "orders", "needs", "wants", "this", "that", "these", "those", "his",
               "her", "their", "our", "my", "your", "new", "old", "from", "about", "what", "which", "who", "has",
               "have", "had", "was", "are", "were", "will", "can", "sir", "madam", "mister", "miss", "mrs", "length",
               "width", "thickness", "quantity", "qty", "estimate", "bill", "invoice", "quotation", "by", "into"}


def candidate_words(norm, cat, cust=None):
    """Spoken words that may be part of a customer's name (not product words, units or numbers)."""
    cust = cust or {}
    skip = set(tokens(" ".join(str(cust.get(k) or "") for k in ("address", "email", "city", "gstin"))))
    out = []
    for t in tokens(norm):
        if (len(t) < 3 or re.fullmatch(r"\d+(?:\.\d+)?", t) or t in STOP or t in SEARCH_SKIP or t in cat.vocab
                or t in skip or re.fullmatch(QTY_UNITS, t) or t in out):
            continue
        out.append(t)
    return out[:8]


def parse_segment(seg, cat, force=None):
    """Parses one spoken item. `force` = read quantity/size/etc. for this product (used for the pick-list)."""
    found = None if force else cat.find_model(seg)
    rest, missing_model = seg, None
    if force:
        p, alts, confidence = force, [], "low"
    elif found and found[0]:
        p, alts, confidence = found[0], [], "high"
        rest = found[2]
    else:
        if found:  # "model XYZ" was said, but no product has that model number
            missing_model, rest = found[1], found[2]
        scored = cat.match(tokens(rest))
        if not scored or scored[0][0] < 1.2:
            return None
        best_score, p, hit = scored[0]
        alts = []
        for sc, q, _ in scored[1:4]:
            if sc >= best_score * 0.8:
                alts.append({"product_id": q["id"], "name": q["name"], "category": q["category"]})
        confidence = "high" if best_score >= 3.5 and not alts else ("medium" if best_score >= 2.2 else "low")

    item = new_item(p, confidence, alts, seg, "search" if force else "model" if found and found[0] else "name")
    if missing_model:
        item["assumed"].append(f"model {missing_model} not found — matched by name")
    s = " " + rest + " "
    # "eight by four" comes from the speech engine as "8/4": a size when the first number is not the smaller one
    # ("8/4" sheet, "7/3" door, "4/4" timber); "3/4 inch" stays a fraction. Only inside an item, so an address
    # such as "12/3 Gandhi Street" is kept as it is.
    s = re.sub(r"(?<![\d./])(\d{1,2})\s*/\s*(\d{1,2})(?![\d./])",
               lambda m: f"{m.group(1)} x {m.group(2)}" if int(m.group(1)) >= int(m.group(2)) else m.group(0), s)

    # rate
    m = re.search(r"(?:\brate\s*(?:is)?|@|\bat)\s*(?:rupees\s*)?" + NUM + r"(?:\s*rupees)?", s) or \
        re.search(r"\brupees\s*" + NUM, s) or re.search(NUM + r"\s*rupees", s)
    if m:
        item["rate"] = float(m.group(1))
        s = _take(s, m)

    # variant (e.g. "18 mm", "slider", "3 x 2 in")
    best_v = None
    for v in p["variants"]:
        vn = _norm_variant(v["name"])
        core = re.sub(r"\s*(?:inch|in|mm)\s*$", "", vn).strip()
        for cand in (vn, core):
            if cand and re.search(r"(?<![\d.])" + re.escape(cand) + r"(?![\d.])", s):
                if best_v is None or len(cand) > len(best_v[1]):
                    best_v = (v, cand)
    if best_v:
        item["variant_id"], item["variant_name"] = best_v[0]["id"], best_v[0]["name"]
        s = s.replace(best_v[1], " ", 1)
    m = re.search(NUM + r"\s*mm\b", s)
    if m:
        if not best_v:
            item["specs"]["Thickness"] = f"{m.group(1)} mm"
        s = _take(s, m)

    # option values (finish, brand, colour ...)
    for key, vals in p["options"].items():
        if key == "sizes":
            continue
        for val in sorted(vals, key=len, reverse=True):
            vn = normalize(val).replace("-", " ")
            if len(vn) >= 3 and re.search(r"\b" + re.escape(vn) + r"\b", s.replace("-", " ")):
                item["specs"][key] = val
                break

    basis = p["pricing_basis"]
    # dimensions
    feet = inches = None
    m = re.search(NUM + r"\s*x\s*" + NUM + r"\s*x\s*" + NUM, s)
    if m:
        a, b, c = (float(m.group(i)) for i in (1, 2, 3))
        if basis == "cft":
            item["length"], item["width"], item["thickness"] = a, b, c
        elif basis == "sqft":
            item["length"], item["width"] = a, b
        s = _take(s, m)
    m = re.search(NUM + r"\s*x\s*" + NUM + r"(\s*(?:inch|feet))?", s)
    if m:
        a, b, unit = float(m.group(1)), float(m.group(2)), (m.group(3) or "").strip()
        if basis == "sqft" and item["length"] is None:
            item["length"], item["width"] = a, b
        elif basis == "cft" and item["width"] is None:
            item["width"], item["thickness"] = a, b
        s = _take(s, m)
    for m in list(re.finditer(NUM + r"\s*feet\b", s)):
        feet = float(m.group(1))
    if feet is not None:
        s = re.sub(NUM + r"\s*feet\b", " ", s, count=1)
        if basis in ("cft", "rft") and item["length"] is None:
            item["length"] = feet
        elif basis == "sqft" and item["length"] is None:
            item["length"] = feet
    inch_vals = [float(x) for x in re.findall(NUM + r"\s*inch\b", s)]
    if inch_vals:
        s = re.sub(NUM + r"\s*inch\b", " ", s)
        if basis == "cft":
            if item["width"] is None and inch_vals:
                item["width"] = inch_vals.pop(0)
            if item["thickness"] is None and inch_vals:
                item["thickness"] = inch_vals.pop(0)
    m = re.search(r"\blength\s*" + NUM, s)
    if m and item["length"] is None and basis != "unit":
        item["length"] = float(m.group(1))
        s = _take(s, m)

    m = re.search(NUM + r"\s*sqft\b", s)
    if m and basis == "sqft" and item["length"] is None:
        item["length"], item["width"] = float(m.group(1)), 1.0
        item["specs"]["Area"] = f"{m.group(1)} sq.ft"
        s = _take(s, m)

    # quantity
    m = re.search(NUM + r"\s*" + QTY_UNITS + r"\b", s)
    if m:
        item["qty"] = float(m.group(1))
        s = _take(s, m)
    nums = [float(x) for x in re.findall(r"(?<![\w.])" + NUM + r"(?![\w.])", s)]
    if p["kind"] == "service":
        if item["rate"] is None and nums:
            if len(nums) >= 2 and item["qty"] is None:
                item["qty"], item["rate"] = nums[0], nums[1]
            else:
                item["rate"] = nums[-1]
    elif item["qty"] is None and nums:
        item["qty"] = nums[0]

    if item["qty"] is None:
        item["qty"] = 1
        item["assumed"].append("quantity 1")
    if basis == "sqft" and item["length"] is None:
        sizes = p["options"].get("sizes")
        if sizes:
            item["length"], item["width"] = sizes[0]
            item["assumed"].append(f"size {sizes[0][0]:g} x {sizes[0][1]:g} ft")
    if p["variants"] and not item["variant_id"]:
        item["assumed"].append("choose type/thickness")
    return item


def rule_parse(text, conn):
    cat = Catalogue(conn)
    norm = normalize(text)
    cust, rest = extract_customer(norm, get_settings(conn).get("customer_prefix", ""))
    notes, rest = extract_notes(rest)
    discount, rest = extract_discount(rest)
    items, unmatched, unsure = [], [], []
    for seg in split_segments(rest):
        it = parse_segment(seg, cat)
        if it is None or it["confidence"] != "high":
            unsure.append(seg)
        if it is None:
            found = cat.find_model(seg)
            if found and found[0] is None:
                unmatched.append(f"model {found[1]} (no product has this model number)")
                continue
        if it is None and items and items[-1]["source_text"]:
            # "commercial ply 12 mm | 15 sheets 8 x 4" — details spoken after the product name
            joined = items[-1]["source_text"] + " " + seg
            again = parse_segment(joined, cat)
            if again and again["product_id"] == items[-1]["product_id"]:
                items[-1] = again
                continue
        if it:
            items.append(it)
        elif re.search(r"[a-z஀-௿]{3,}", seg) and not re.fullmatch(r"[\s\w]{0,3}", seg):
            leftover = " ".join(t for t in tokens(seg) if t not in STOP)
            if leftover.strip():
                unmatched.append(seg)
    # a vague word ("door", "plywood") fits several products equally: don't guess one, list them all
    vague = [it for it in items if it["confidence"] != "high" and len(it["alternatives"]) >= 2]
    items = [it for it in items if it not in vague]
    unsure = [it["source_text"] for it in vague] + [s for s in unsure if s not in {v["source_text"] for v in vague}]
    # every product that fits what was said, best first, with the spoken quantity/size filled in
    taken = {it["product_id"] for it in items}
    found, listed = {}, set()
    for seg in unsure:
        for sc, p, _ in cat.match(tokens(seg))[:12]:
            if p["id"] not in taken and sc >= 0.8:
                listed.add(seg)
                if sc > found.get(p["id"], (0, None, None))[0]:
                    found[p["id"]] = (sc, p, seg)
    unmatched = [u for u in unmatched if u not in listed]
    product_matches = []
    for sc, p, seg in sorted(found.values(), key=lambda x: -x[0])[:12]:
        it = parse_segment(seg, cat, force=p)
        it["assumed"] = [a for a in it["assumed"] if a != "quantity 1"]
        product_matches.append(it)
    return {"customer": cust, "items": items, "discount": discount, "notes": notes, "unmatched": unmatched,
            "product_matches": product_matches, "search_words": candidate_words(norm, cat, cust),
            "normalized_text": norm, "engine": "rules"}


# ------------------------------------------------------------------ optional LLM
def llm_parse(text, conn):
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key or os.environ.get("AI_ASSISTANT_MODE", "rules").lower() != "llm":
        return None
    cat = Catalogue(conn)
    catalog = [{"id": p["id"], "name": p["name"], "model_no": p.get("model_no"), "category": p["category"],
                "basis": p["pricing_basis"],
                "variants": [{"id": v["id"], "name": v["name"]} for v in p["variants"]],
                "options": {k: v for k, v in p["options"].items() if k != "sizes"}} for p in cat.products]
    prompt = (
        "You convert a shop assistant's spoken order (English/Tamil/mixed, Indian timber & plywood shop) into JSON. "
        "Use ONLY product ids and variant ids from the catalogue. Dimensions: sqft items need length & width in feet; "
        "cft (timber) items need length in feet, width and thickness in inches; rft items need length in feet. "
        "For service/charge items a plain amount is the rate. If a model number is said, use the product whose "
        "model_no matches (ignore spaces and dashes). If a customer ID is said, put its number in "
        "customer.code_number. Return ONLY JSON of the form "
        '{"customer":{"name":"","phone":"","whatsapp":"","address":"","city":"","gstin":"","email":""},'
        '"items":[{"product_id":0,"variant_id":null,"qty":1,"length":null,"width":null,"thickness":null,'
        '"rate":null,"specs":{}}],"discount":null,"notes":""}. Omit unknown values. '
        f"Catalogue: {json.dumps(catalog, ensure_ascii=False)}\nOrder: {text}")
    body = json.dumps({"model": os.environ.get("AI_MODEL", "claude-sonnet-5-5"), "max_tokens": 1500,
                       "messages": [{"role": "user", "content": prompt}]}).encode()
    req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=body, method="POST", headers={
        "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        out = json.loads(resp.read().decode())
    raw = "".join(b.get("text", "") for b in out.get("content", []) if b.get("type") == "text")
    m = re.search(r"\{.*\}", raw, re.S)
    data = json.loads(m.group(0))
    by_id = {p["id"]: p for p in cat.products}
    items = []
    for it in data.get("items") or []:
        p = by_id.get(int(it.get("product_id") or 0))
        if not p:
            continue
        v = next((v for v in p["variants"] if v["id"] == it.get("variant_id")), None)
        item = {"product_id": p["id"], "name": p["name"], "category": p["category"], "kind": p["kind"],
                "pricing_basis": p["pricing_basis"], "unit": p["unit"], "variant_id": v["id"] if v else None,
                "variant_name": v["name"] if v else None, "qty": float(it.get("qty") or 1),
                "length": it.get("length"), "width": it.get("width"), "thickness": it.get("thickness"),
                "rate": it.get("rate"), "specs": {k: str(x) for k, x in (it.get("specs") or {}).items()},
                "confidence": "high", "alternatives": [], "source_text": "", "assumed": [],
                "model_no": p.get("model_no"), "matched_by": "llm", "price_set": True}
        if p["pricing_basis"] == "sqft" and not item["length"] and p["options"].get("sizes"):
            item["length"], item["width"] = p["options"]["sizes"][0]
            item["assumed"].append("default size")
        items.append(item)
    cust = {k: v for k, v in (data.get("customer") or {}).items() if v}
    try:
        cust["code_number"] = int(re.sub(r"\D", "", str(cust.pop("code_number", ""))) or 0) or None
    except ValueError:
        cust["code_number"] = None
    if not cust["code_number"]:
        cust.pop("code_number")
    if cust.get("phone"):
        cust["phone"] = re.sub(r"\D", "", cust["phone"])[-10:]
    return {"customer": cust, "items": items, "discount": data.get("discount"), "notes": data.get("notes") or "",
            "unmatched": [], "normalized_text": text, "engine": "llm"}


def parse(text, conn):
    text = (text or "").strip()[:2000]
    if not text:
        return {"customer": {}, "items": [], "discount": None, "notes": "", "unmatched": [], "engine": "rules"}
    try:
        res = llm_parse(text, conn)
        if res is not None:
            res["product_matches"] = []
            res["search_words"] = candidate_words(normalize(text), Catalogue(conn), res.get("customer"))
            return res
    except Exception:  # network/LLM problems must never block the shop counter
        pass
    return rule_parse(text, conn)
