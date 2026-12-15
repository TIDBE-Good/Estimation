"""The shop's own AI assistant: built into the app, works offline, no outside AI service, no API key.

For a question typed or spoken in English, Tamil or Tanglish ("இந்த மாசம் சேல்ஸ் எவ்வளவு?", "who owes me money?",
"Ravi's balance", "price of 18 mm plywood", "how do I make a bill?", "open bill 12") it:
1. understands WHAT is asked (the intent) and for WHICH period, customer, product, bill or page;
2. analyses the shop's own data by itself: compares periods, projects the month, finds overdue money, quotes about
   to lapse, best sellers, regular customers who stopped buying, products without a price ... and suggests what to do;
3. answers in a few spoken sentences with figures, lists, steps and buttons (open a page, call, WhatsApp reminder);
4. guides people through the app (how to do things, what the page on screen is for) and gives a "today" briefing;
5. learns: a phrasing someone in the shop teaches it is remembered for everyone (kept in the voice memory).

Read-only: it never creates, changes or deletes shop data. Staff see only their own figures unless they may see all
reports (the same rule as Reports / Home); customer and bill questions follow the same visibility as the app itself.
"""
import copy
import json
import re
from calendar import monthrange
from datetime import datetime, timedelta
from functools import lru_cache

from flask import Blueprint, g, jsonify, request

from . import voice as voice_memory
from .auth import has_perm
from .calc import price_source
from .customers import customer_summary, scope_sql
from .db import get_db, row, rows, scalar
from .settings_store import get_settings
from .tamil import has_tamil, lev, sound_of, to_latin
from .util import ApiError, clean_text, now, today_str

bp = Blueprint("agent", __name__, url_prefix="/api/agent")


# ============================================================================================ words
STOP = set("""a an the of for to in on at is are was were be been am me my mine our ours us we i you your yours please
pls plz tell show give what whats how much many which who whom whose when where did do does done has have had and or with
about from by this that these those it its can could would will shall should there any all amount rs rupees rupee get got
find check know want need just so far now ok okay then also than more one some see let lets look kindly sir madam dear
like same""".split())
STOP_TA = {"என்ன", "எவ்வளவு", "எத்தனை", "யார்", "யாரு", "எந்த", "இந்த", "அந்த", "சொல்லு", "சொல்லுங்க", "சொல்லுங்கள்",
           "காட்டு", "காட்டுங்க", "கொடு", "உள்ள", "இருக்கு", "இருக்கிறது", "ஆகும்", "ஆச்சு", "மொத்தம்", "ரூபாய்",
           "எங்கள்", "நம்ம", "நமது", "என்", "எனக்கு", "ஆனது", "வந்தது", "செய்", "பார்", "பாரு", "தான்", "கிட்ட",
           "எப்போ", "எப்போது", "இருந்து", "வரை", "மற்றும்", "கூட", "சரி", "அப்போ", "அப்ப", "இது", "அது", "ஒரு"}
NUMBER_WORDS = {"zero": "0", "one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6", "seven": "7",
                "eight": "8", "nine": "9", "ten": "10", "eleven": "11", "twelve": "12", "fifteen": "15", "twenty": "20",
                "thirty": "30", "forty": "40", "fifty": "50", "sixty": "60", "ninety": "90", "hundred": "100"}
SUPERLATIVE = {"top", "best", "most", "highest", "maximum", "max", "biggest", "largest", "popular", "leading", "fastest"}
SUPERLATIVE_TA = ("அதிகம்", "அதிகமா", "சிறந்த", "முதல்", "பெரிய", "டாப்", "பெஸ்ட்")
PRODUCT_NOUNS = {"product", "products", "item", "items", "material", "materials", "goods"}
PRODUCT_NOUNS_TA = ("பொருள்", "பொருட்கள்", "ப்ராடக்ட்", "ஐட்டம்")
CUSTOMER_NOUNS = {"customer", "customers", "client", "clients", "buyer", "buyers", "party", "parties"}
CUSTOMER_NOUNS_TA = ("வாடிக்கையாளர்", "கஸ்டமர்")
COUNT_WORDS = ["how many", "count", "number of", "new", "total", "எத்தனை", "புதிய"]
PRONOUNS = {"he", "she", "him", "her", "his", "their", "them", "they", "அவர்", "அவரு", "அவருடைய", "அவங்க", "அவருக்கு",
            "அவரோட", "அவங்களோட"}
THIS_WORDS = {"this", "here", "current", "இந்த", "இது", "இங்கே", "இங்க", "இந்தப்", "இவர்", "இவரு", "இவங்க", "இவருடைய"}
FOLLOWUP_START = ("what about", "how about", "and", "also", "then", "same for", "what of", "அப்போ", "அப்ப", "அப்புறம்",
                  "மற்றும்", "அதே")

# intent -> words (en: English/Tanglish whole words; weak: count half; ta: Tamil word starts — Tamil adds endings;
# ph: phrases, count double)
INTENTS = {
    "sales": {"en": ["sales", "sale", "sold", "sell", "selling", "revenue", "turnover", "billing", "billed", "income",
                     "earnings", "earned", "profit", "profits", "margin", "vyabaram", "viyabaram", "vyaparam",
                     "virpanai", "vithathu"],
              "weak": ["business", "bill", "bills", "invoice", "invoices"],
              "ta": ["விற்பனை", "விற்றது", "விற்றோம்", "வியாபாரம்", "வருமானம்", "வித்தது", "விற்ற", "சேல்ஸ்",
                     "பிசினஸ்", "லாபம்"],
              "ph": ["how much did we sell", "how much sold", "bill amount", "how much did we make", "did we make",
                     "we made"]},
    "collections": {"en": ["collected", "collection", "collections", "received", "receipts", "receipt", "payments",
                           "payment", "paid", "cash", "upi", "deposits", "vasool", "vasul", "varavu"],
                    "weak": ["money"],
                    "ta": ["வசூல்", "வரவு", "கலெக்ஷன்", "பேமெண்ட்", "பேமென்ட்"],
                    "ph": ["money came", "money received", "how much came", "got paid", "பணம் வந்தது", "வந்த பணம்",
                           "பணம் வரவு"]},
    "dues": {"en": ["due", "dues", "outstanding", "balance", "owe", "owes", "owing", "owed", "credit", "receivable",
                    "receivables", "unpaid", "overdue", "debt", "debts", "baaki", "baki", "bakki", "kadan", "nilluvai",
                    "niluvai"],
             "weak": ["pending"],
             "ta": ["பாக்கி", "நிலுவை", "கடன்", "டியூ", "பேலன்ஸ்", "காலதாமதம்", "தாமதம்", "பெண்டிங்", "கொடுக்கணும்",
                    "தரணும்"],
             "ph": ["not paid", "yet to pay", "has to pay", "have to pay", "should pay", "who owes", "not yet paid",
                    "money to collect", "to collect", "கொடுக்க வேண்டும்", "தர வேண்டும்", "வர வேண்டும்",
                    "வர வேண்டிய",
                    # "owes us money" as the speech engine writes it in an Indian accent
                    "owns us money", "owns as money", "own us money", "owns me money", "owns money", "was as money",
                    "was us money", "was just money", "who was money"]},
    "top_products": {"en": ["bestseller", "bestsellers"],
                     "ph": ["best selling", "best seller", "best sellers", "most sold", "fast moving", "top products",
                            "top items", "top product", "selling most", "sells most", "sold most", "what sells",
                            "which product", "what product", "popular products", "அதிகம் விற்ற", "அதிகமாக விற்ற",
                            "அதிகம் விற்பனை", "சிறந்த பொருள்", "எந்த பொருள்"]},
    "top_customers": {"ph": ["top customers", "top customer", "best customers", "best customer", "biggest customers",
                             "who buys most", "who bought most", "regular customers", "loyal customers",
                             "பெரிய வாடிக்கையாளர்", "முக்கிய வாடிக்கையாளர்", "சிறந்த வாடிக்கையாளர்"]},
    "estimates": {"en": ["estimate", "estimates", "estimation", "quotation", "quotations", "quote", "quotes", "enquiry",
                         "enquiries", "conversion", "converted", "expiring", "expire", "expiry", "expired",
                         "mathippeedu"],
                  "ta": ["மதிப்பீடு", "கொட்டேஷன்", "எஸ்டிமேட்"]},
    "customer_info": {"en": ["details", "detail", "profile", "history", "contact", "address", "info", "information",
                             "vivaram"],
                      "ta": ["விவரம்", "விவரங்கள்", "முகவரி", "தகவல்"],
                      "ph": ["last bought", "last purchase", "when did", "phone number", "mobile number",
                             "tell me about", "who is", "details of", "about customer"]},
    "contact": {"en": ["call", "ring", "dial", "whatsapp", "remind", "reminder", "message", "sms"],
                "ta": ["அழை", "கால்", "வாட்ஸ்அப்", "நினைவூட்ட", "மெசேஜ்"],
                "ph": ["send reminder", "send a reminder", "phone him", "phone her"]},
    "customers_count": {"ph": ["how many customers", "new customers", "customer count", "number of customers",
                               "total customers", "எத்தனை வாடிக்கையாளர்", "புதிய வாடிக்கையாளர்"]},
    "price": {"en": ["price", "prices", "rate", "rates", "cost", "costs", "mrp", "priced", "pricing", "vilai"],
              "ta": ["விலை", "ரேட்", "பிரைஸ்"],
              "ph": ["how much is", "how much does", "how much for"]},
    "unpriced": {"en": ["unpriced"],
                 "ph": ["no price", "price not set", "without price", "without a price", "missing price",
                        "missing prices", "not priced", "prices missing", "rate not set", "no rate", "விலை இல்லை",
                        "விலை இல்லாத"]},
    "gst": {"en": ["gst", "tax", "taxes", "cgst", "sgst", "igst"], "ta": ["ஜிஎஸ்டி", "வரி"]},
    "staff": {"en": ["staff", "employee", "employees", "salesman", "salesmen", "team", "performance", "worker",
                     "workers"],
              "ta": ["பணியாளர்", "ஊழியர்", "ஸ்டாஃப்"],
              "ph": ["who sold", "who made"]},
    "analysis": {"en": ["analyse", "analyze", "analysis", "analysing", "analyzing", "insight", "insights", "summary",
                        "overview", "suggest", "suggestion", "suggestions", "advice", "tips", "improve", "health",
                        "highlights", "alerts", "forecast", "prediction", "predict", "trend", "trends", "growth"],
                 "ta": ["பகுப்பாய்வு", "சுருக்கம்", "ஆலோசனை", "அறிக்கை", "முன்னேற்றம்"],
                 "ph": ["how is my business", "how is business", "how is the business", "how are we doing",
                        "how is the shop", "how is shop", "business going", "what happened", "anything important",
                        "வியாபாரம் எப்படி", "எப்படி இருக்கு", "எப்படி போகுது", "எப்படி போகிறது"]},
    # the day's briefing; its phrases count single, so "today's sales" stays a sales question
    "today": {"en": ["briefing", "brief", "agenda", "todo", "tasks"],
              "ta": ["நிலவரம்"],
              "ph": ["today update", "today summary", "summary of today", "summary for today", "what to do today",
                     "what should i do", "what can i do today", "things to do", "guide me today", "today things",
                     "today work", "morning update", "daily update", "day summary", "inniku enna seyyanum",
                     "இன்றைய நிலவரம்", "இன்று செய்ய", "என்ன செய்ய வேண்டும்", "செய்ய வேண்டியவை", "இன்றைய வேலை"]},
    "help": {"en": ["help", "commands", "udhavi"], "ta": ["உதவி"],
             "ph": ["what can you do", "what can i ask", "what all can you do", "என்ன செய்ய முடியும்",
                    "என்ன கேட்கலாம்"]},
    "greeting": {"en": ["hi", "hello", "hey", "vanakkam", "namaste", "namaskaram"], "ta": ["வணக்கம்"],
                 "ph": ["good morning", "good afternoon", "good evening"]},
    "thanks": {"en": ["thanks", "thank", "thx", "nandri"], "ta": ["நன்றி"]},
}
# when two meanings score the same, the more specific one wins
PRIORITY = {"dues": 9, "unpriced": 9, "collections": 8, "top_products": 8, "top_customers": 8, "customers_count": 8,
            "contact": 7, "estimates": 6, "price": 6, "gst": 6, "staff": 5, "customer_info": 4, "sales": 3,
            "analysis": 2, "today": 1.5, "help": 1, "greeting": 0, "thanks": 0}
SMALL_TALK = {"help", "greeting", "thanks"}
CUSTOMER_INTENTS = {"sales", "dues", "customer_info", "estimates", "collections", "contact"}
PRODUCT_INTENTS = {"sales", "price"}

# how-to questions about using the app
HOWTO_EN = ["how to", "how do i", "how can i", "how do we", "how can we", "how should i", "how will i", "how i",
            "steps to", "steps for", "way to", "teach me", "show me how", "explain how", "where do i", "where can i",
            "where to", "how does", "help me to", "guide me on", "guide me to", "guide me how", "eppadi", "epdi"]
TA_HOW = ("எப்படி", "எங்கே", "எங்க")
TA_DO = ("போடு", "போட", "செய்", "உருவாக்", "பதிவு", "அனுப்ப", "சேர்", "மாற்ற", "எடு", "பகிர", "கொடு", "வாங்க",
         "பார்க்க", "திற", "பயன்படுத்த", "நீக்க", "ரத்து")

# pages people can ask to open: (route, English phrases, Tamil phrases, admin only, (name en, name ta))
PAGES = [
    ("/estimates/new", ["new estimate", "create estimate", "make estimate", "make an estimate", "new quotation",
                        "add estimate", "estimate form", "new estimation"], ["புதிய மதிப்பீடு"], False,
     ("New Estimate", "புதிய மதிப்பீடு")),
    ("/invoices?status=overdue", ["overdue bills", "late bills", "overdue invoices"], ["தாமத பில்", "காலதாமத பில்"],
     False, ("overdue bills", "தாமதமான பில்கள்")),
    ("/invoices?status=due", ["unpaid bills", "pending bills", "due bills", "bills to collect", "unpaid invoices",
                              "pending invoices"], ["பாக்கி பில்", "நிலுவை பில்"], False,
     ("bills to collect", "வசூலிக்க வேண்டிய பில்கள்")),
    ("/invoices", ["bills", "bill", "invoices", "invoice", "bill list", "billing page"], ["பில்", "இன்வாய்ஸ்"], False,
     ("Bills", "பில்கள்")),
    ("/estimates", ["estimates", "estimate", "quotations", "estimate list"], ["மதிப்பீடு", "எஸ்டிமேட்"], False,
     ("Estimates", "மதிப்பீடுகள்")),
    ("/payments", ["payments", "receipts", "payment list", "payment page"], ["வரவுகள்", "பேமெண்ட்"], False,
     ("Payments", "பணம் வரவு")),
    ("/reports?r=gst", ["gst report", "tax report"], ["ஜிஎஸ்டி அறிக்கை"], False, ("GST report", "ஜிஎஸ்டி அறிக்கை")),
    ("/reports", ["reports", "report"], ["அறிக்கை", "ரிப்போர்ட்"], False, ("Reports", "அறிக்கைகள்")),
    ("/profile", ["profile", "my account", "password", "my profile"], ["கணக்கு", "சுயவிவரம்"], False,
     ("Profile", "சுயவிவரம்")),
    ("/", ["home", "dashboard", "main page", "home page"], ["முகப்பு"], False, ("Home", "முகப்பு")),
    ("/customers", ["customers", "customer list", "all customers"], ["வாடிக்கையாளர்கள்"], True,
     ("Customers", "வாடிக்கையாளர்கள்")),
    ("/admin/prices", ["price list", "prices", "rate list"], ["விலை பட்டியல்"], True, ("Price List", "விலை பட்டியல்")),
    ("/admin/products", ["products", "product list", "items list"], ["பொருட்கள்"], True, ("Products", "பொருட்கள்")),
    ("/admin/categories", ["categories", "category"], ["வகைகள்"], True, ("Categories", "வகைகள்")),
    ("/admin/users", ["staff list", "users", "staff", "employees"], ["பணியாளர்கள்"], True, ("Staff", "பணியாளர்கள்")),
    ("/admin/settings", ["settings", "company settings", "company details"], ["அமைப்புகள்"], True,
     ("Settings", "அமைப்புகள்")),
    ("/admin/audit", ["audit", "activity log", "history log"], ["செயல்பாட்டு பதிவு"], True,
     ("Activity log", "செயல்பாட்டு பதிவு")),
    ("/admin/trash", ["trash", "deleted items", "recycle bin"], ["குப்பை"], True, ("Trash", "குப்பை")),
    ("/admin/backup", ["backup", "back up"], ["காப்பு", "பேக்கப்"], True, ("Backup", "காப்பு")),
]
STRONG_VERBS = {"open", "go", "goto", "take", "launch", "navigate", "visit", "thira", "thirakka"}
STRONG_VERBS_TA = ("திற",)
PAGE_WORDS = {"page", "screen"}
PAGE_WORDS_TA = ("பக்கம்",)
STRONG_NAV = STRONG_VERBS | PAGE_WORDS
WEAK_NAV = {"show", "display", "view", "list", "kaattu", "kaatu"}
WEAK_NAV_TA = ("காட்ட", "காட்டு", "காண்பி")
# ordinary words that are never a customer's name
NOT_NAMES = {"send", "make", "create", "add", "want", "bring", "shop", "store", "time", "day", "days", "date", "dates",
             "yes", "not", "number", "only", "every", "each", "give", "tell", "said", "says", "know", "money", "check"}


def _tokenize(text):
    t = str(text or "").lower()
    t = re.sub(r"[’'`]s\b", " ", t)  # Ravi's -> Ravi
    t = re.sub(r"[^a-z0-9஀-௿]+", " ", t)
    return [NUMBER_WORDS.get(w, w) for w in t.split() if w]


def ta_stem(w):
    """The start of a Tamil word that its inflected forms share: மாதம் -> மாத (மாதத்தில்), மதிப்பீடு -> மதிப்பீட."""
    if len(w) > 4 and w.endswith("ம்"):
        return w[:-2]
    if len(w) > 3 and w.endswith("ு"):
        return w[:-1]
    return w


TA_SUFFIXES = sorted(["யோட", "வோட", "யோடு", "வோடு", "ோட", "ோடு", "ுடைய", "யுடைய", "வுடைய", "ுக்கு", "வுக்கு",
                      "க்கு", "ுக்கான", "க்கான", "யிடம்", "ிடம்", "விடம்", "யின்", "ின்", "வின்", "கிட்ட", "ிட்ட",
                      "யிட்ட"], key=len, reverse=True)
VOWEL_SIGNS = set("ாிீுூெேைொோௌ")


def strip_ta(token):
    """A name with its Tamil ending taken off: ரவியோட -> ரவி, முருகனுக்கு -> முருகன்."""
    if not has_tamil(token):
        return token
    for suf in TA_SUFFIXES:
        if token.endswith(suf) and len(token) > len(suf) + 1:
            base = token[: -len(suf)]
            return base + "்" if suf[0] in VOWEL_SIGNS else base
    return token


@lru_cache(maxsize=50000)
def _skel(word):
    return sound_of(to_latin(word) if has_tamil(word) else word)


def alike(a, b):
    """Do two words sound the same (across Tamil script and English letters)? Same rule as tamil.sounds_alike."""
    x, y = _skel(a), _skel(b)
    if len(x) < 2 or len(y) < 2:
        return False
    return x == y or (min(len(x), len(y)) >= 3 and lev(x, y, 1) <= 1)


class Q:
    """What was understood from one question."""

    def __init__(self, text, lang):
        self.text = str(text or "")
        self.lang = "ta" if (str(lang or "").lower().startswith("ta") or has_tamil(self.text)) else "en"
        self.tokens = _tokenize(self.text)
        self.norm = " ".join(self.tokens)
        self.latin = [to_latin(t) if has_tamil(t) else t for t in self.tokens]
        self.intent = None
        self.scores, self.intent_tokens = {}, {}
        self.used = set()  # tokens that belong to the intent / period / page (not names)
        self.period, self.period_extra, self.period_explicit = None, None, False
        self.customer, self.customers = None, []
        self.products, self.variant = [], None
        self.nav, self.nav_verb, self.doc, self.topic = None, None, None, None
        self.howto, self.follow, self.profit = False, False, False
        self.mine = False

    def t(self, en, ta):
        return ta if self.lang == "ta" else en

    @property
    def product(self):
        return self.products[0] if len(self.products) == 1 else None

    def content(self):
        """Tokens that are not filler words."""
        return [t for t in self.tokens if t not in STOP and t not in STOP_TA]


def _word_hit(q, kw, tamil=False):
    """Token positions where keyword `kw` is. Tamil keywords: the start of a word (Tamil adds endings). English:
    the word or its plural; a Tamil-script word that sounds like it (சேல்ஸ் ~ sales); a typing slip in a long word."""
    hits = set()
    if tamil:
        stem = ta_stem(kw)
        return {i for i, tok in enumerate(q.tokens) if tok.startswith(stem)}
    ks = _skel(kw)
    for i, tok in enumerate(q.tokens):
        if tok == kw or (len(kw) >= 4 and tok in (kw + "s", kw + "es")):
            hits.add(i)
        elif has_tamil(tok):
            # English shop words said in Tamil script: சேல்ஸ் ~ sales. Short sounds must match exactly.
            ts = _skel(tok)
            if tok not in STOP_TA and len(ks) >= 3 and (ts == ks or (min(len(ts), len(ks)) >= 4 and lev(ts, ks, 1) <= 1)):
                hits.add(i)
        elif tok not in EXACT_KW and len(kw) >= 6 and len(tok) >= 5 and tok[0] == kw[0] and (
                lev(tok, kw, 1) <= 1 or (kw.startswith(tok) and len(kw) - len(tok) <= 3)):
            hits.add(i)
    return hits


EXACT_KW = {w for _d_ in INTENTS.values() for w in list(_d_.get("en", ())) + list(_d_.get("weak", ()))}


def _phrase_hit(q, phrase):
    """Token positions of a phrase (Tamil words in it may carry endings)."""
    words = _tokenize(phrase)
    n = len(words)
    if not n:
        return set()
    for i in range(len(q.tokens) - n + 1):
        for k, w in enumerate(words):
            tok = q.tokens[i + k]
            if has_tamil(w):
                if not tok.startswith(ta_stem(w)):
                    break
            elif tok != w and not (len(w) >= 4 and tok in (w + "s", w + "es")):
                break
        else:
            return set(range(i, i + n))
    return set()


def _any(q, words, ta=()):
    return any(_word_hit(q, w) for w in words) or any(_word_hit(q, w, True) for w in ta)


def score_intents(q):
    for name, d in INTENTS.items():
        word_hits, weak_hits, phrase_hits, phrases = set(), set(), set(), 0
        for w in d.get("en", ()):
            word_hits |= _word_hit(q, w)
        for w in d.get("ta", ()):
            word_hits |= _word_hit(q, w, tamil=True)
        for w in d.get("weak", ()):
            weak_hits |= _word_hit(q, w)
        for ph in d.get("ph", ()):
            h = _phrase_hit(q, ph)
            if h:
                phrases += 1
                phrase_hits |= h
        s = (len(word_hits - phrase_hits) + 0.5 * len(weak_hits - word_hits - phrase_hits)
             + (1.0 if name == "today" else 2.0) * phrases)
        if s:
            q.scores[name] = s
            q.intent_tokens[name] = word_hits | weak_hits | phrase_hits
    sup = _any(q, SUPERLATIVE, SUPERLATIVE_TA)
    prod_noun = _any(q, PRODUCT_NOUNS, PRODUCT_NOUNS_TA)
    cust_noun = _any(q, CUSTOMER_NOUNS, CUSTOMER_NOUNS_TA)
    blockers = {"dues", "unpriced", "estimates", "price", "contact"}
    if sup and prod_noun and not (q.scores.keys() & blockers):
        q.scores["top_products"] = q.scores.get("top_products", 0) + 3
    if sup and cust_noun and not (q.scores.keys() & blockers):
        q.scores["top_customers"] = q.scores.get("top_customers", 0) + 3
    if cust_noun and not sup and any(_phrase_hit(q, w) for w in COUNT_WORDS) and not (
            q.scores.keys() & {"dues", "sales", "estimates", "collections", "contact"}):
        q.scores["customers_count"] = q.scores.get("customers_count", 0) + 2.5
    if "unpriced" in q.scores:  # "price not set" is about missing prices, not a price lookup
        q.scores.pop("price", None)
    q.profit = any(t in ("profit", "profits", "margin") or t.startswith("லாபம") for t in q.tokens)
    for toks in q.intent_tokens.values():
        q.used |= toks
    for i, tok in enumerate(q.tokens):
        if tok in SUPERLATIVE or tok in PRODUCT_NOUNS or tok in CUSTOMER_NOUNS or tok.startswith(
                SUPERLATIVE_TA + PRODUCT_NOUNS_TA + CUSTOMER_NOUNS_TA):
            q.used.add(i)


def best_intent(q, exclude=()):
    cands = {k: v for k, v in q.scores.items() if k not in exclude}
    if any(k not in SMALL_TALK for k in cands):
        cands = {k: v for k, v in cands.items() if k not in SMALL_TALK}
    if not cands:
        return None
    return max(cands.items(), key=lambda kv: (kv[1], PRIORITY.get(kv[0], 0)))[0]


ALL_INTENT_WORDS = set()
for _d_ in INTENTS.values():
    ALL_INTENT_WORDS |= set(_d_.get("en", ())) | set(_d_.get("weak", ()))
    ALL_INTENT_WORDS |= {w for p in _d_.get("ph", ()) for w in _tokenize(p) if not has_tamil(w)}
ALL_INTENT_WORDS |= SUPERLATIVE | PRODUCT_NOUNS | CUSTOMER_NOUNS | STRONG_NAV | WEAK_NAV
ALL_INTENT_WORDS |= {w for _p in PAGES for ph in _p[1] for w in _tokenize(ph)}
ALL_INTENT_WORDS |= {w for m in HOWTO_EN for w in _tokenize(m)}
TA_INTENT_STEMS = tuple({ta_stem(w) for _d_ in INTENTS.values() for w in _d_.get("ta", ())}
                        | {ta_stem(w) for _d_ in INTENTS.values() for p in _d_.get("ph", ()) for w in _tokenize(p)
                           if has_tamil(w)})


def _strong_verb(q):
    return any(t in STRONG_VERBS for t in q.tokens) or any(t.startswith(STRONG_VERBS_TA) for t in q.tokens)


def find_nav_verb(q):
    if _strong_verb(q) or any(t in PAGE_WORDS for t in q.tokens) or any(t.startswith(PAGE_WORDS_TA) for t in q.tokens):
        return "strong"
    if any(t in WEAK_NAV for t in q.tokens) or any(t.startswith(WEAK_NAV_TA) for t in q.tokens):
        return "weak"
    return None


def find_nav(q):
    """A page named in the question ("bills", "unpaid bills", "price list"): the longest match wins."""
    best = None
    for order, (route, en, ta, admin_only, title) in enumerate(PAGES):
        for ph in en + ta:
            h = _phrase_hit(q, ph)
            if h and (best is None or len(h) > len(best["hits"])):
                best = {"route": route, "admin": admin_only, "title": title, "hits": h, "order": order}
    return best


# ============================================================================================ periods
MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november",
          "december"]
MONTHS_TA = ["ஜனவரி", "பிப்ரவரி", "மார்ச்", "ஏப்ரல்", "மே", "ஜூன்", "ஜூலை", "ஆகஸ்ட்", "செப்டம்பர்", "அக்டோபர்",
             "நவம்பர்", "டிசம்பர்"]
PERIOD_WORDS = [  # checked in this order ("last week" before "week")
    ("today", ["today", "todays", "tdy", "inniku", "innaiku", "indru", "inaiku"],
     ["இன்று", "இன்னைக்கு", "இன்றைய", "இன்னிக்கு", "இன்றைக்கு", "டுடே"]),
    ("yesterday", ["yesterday", "nethu", "netru", "nethiku"], ["நேற்று", "நேத்து", "நேற்றைய", "யெஸ்டர்டே"]),
    ("last_week", ["last week", "previous week", "past week", "pona vaaram", "pona varam"],
     ["போன வாரம்", "கடந்த வாரம்", "முந்தைய வாரம்"]),
    ("this_week", ["this week", "week", "weekly", "indha vaaram", "intha vaaram"], ["இந்த வாரம்", "வாரம்"]),
    ("last_month", ["last month", "previous month", "past month", "pona maasam", "pona masam", "pona month"],
     ["போன மாதம்", "போன மாசம்", "கடந்த மாதம்", "முந்தைய மாதம்", "லாஸ்ட் மந்த்"]),
    ("this_month", ["this month", "month", "monthly", "indha maasam", "intha maasam", "indha masam", "intha masam"],
     ["இந்த மாதம்", "இந்த மாசம்", "மாதம்", "மாசம்", "திஸ் மந்த்"]),
    ("last_year", ["last year", "previous year", "pona varusham"],
     ["போன வருடம்", "போன வருஷம்", "கடந்த ஆண்டு", "கடந்த வருடம்"]),
    ("fy", ["financial year", "this fy", "fy", "current fy"], ["நிதியாண்டு", "நிதி ஆண்டு"]),
    ("this_year", ["this year", "year", "yearly", "annual", "indha varusham"],
     ["இந்த வருடம்", "இந்த வருஷம்", "இந்த ஆண்டு", "வருடம்", "வருஷம்"]),
    ("all", ["all time", "ever", "till now", "so far", "overall", "since start", "ithuvarai"], ["இதுவரை", "மொத்தமாக"]),
]
PERIOD_LABELS = {"today": ("today", "இன்று"), "yesterday": ("yesterday", "நேற்று"),
                 "this_week": ("this week", "இந்த வாரம்"), "last_week": ("last week", "போன வாரம்"),
                 "this_month": ("this month", "இந்த மாதம்"), "last_month": ("last month", "போன மாதம்"),
                 "this_year": ("this year", "இந்த வருடம்"), "last_year": ("last year", "போன வருடம்"),
                 "fy": ("this financial year", "இந்த நிதியாண்டில்"), "all": ("so far (all time)", "இதுவரை")}
for _k, _en, _ta in PERIOD_WORDS:
    ALL_INTENT_WORDS |= {w for p in _en for w in _tokenize(p)}
ALL_INTENT_WORDS |= set(MONTHS) | {m[:3] for m in MONTHS}


def _d(s):
    return datetime.strptime(str(s)[:10], "%Y-%m-%d")


def _s(d):
    return d.strftime("%Y-%m-%d")


def _int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def period_range(key, extra=None, today=None):
    """(from, to, label_en, label_ta) for a period."""
    t = _d(today or today_str())
    if key == "today":
        f = e = t
    elif key == "yesterday":
        f = e = t - timedelta(days=1)
    elif key == "this_week":
        f, e = t - timedelta(days=t.weekday()), t
    elif key == "last_week":
        f = t - timedelta(days=t.weekday() + 7)
        e = f + timedelta(days=6)
    elif key == "this_month":
        f, e = t.replace(day=1), t
    elif key == "last_month":
        e = t.replace(day=1) - timedelta(days=1)
        f = e.replace(day=1)
    elif key == "this_year":
        f, e = t.replace(month=1, day=1), t
    elif key == "last_year":
        f, e = t.replace(year=t.year - 1, month=1, day=1), t.replace(year=t.year - 1, month=12, day=31)
    elif key == "fy":
        f, e = t.replace(year=t.year if t.month >= 4 else t.year - 1, month=4, day=1), t
    elif key == "all":
        f, e = t.replace(year=2000, month=1, day=1), t
    elif key == "days":
        n = max(1, min(_int(extra) or 7, 3650))
        f, e = t - timedelta(days=n - 1), t
        return _s(f), _s(e), f"in the last {n} days", f"கடந்த {n} நாட்களில்"
    elif key == "months":
        n = max(1, min(_int(extra) or 3, 120))
        y, m = t.year, t.month - (n - 1)
        while m < 1:
            m += 12
            y -= 1
        f, e = t.replace(year=y, month=m, day=1), t
        return _s(f), _s(e), f"in the last {n} months", f"கடந்த {n} மாதங்களில்"
    elif key == "month":
        m, y = (list(extra) + [None])[:2] if isinstance(extra, (list, tuple)) else (_int(extra), None)
        m = max(1, min(_int(m) or t.month, 12))
        y = _int(y) or (t.year if m <= t.month else t.year - 1)
        f = datetime(y, m, 1)
        e = min(datetime(y, m, monthrange(y, m)[1]), t)
        return _s(f), _s(e), f"in {MONTHS[m - 1].title()} {y}", f"{y} {MONTHS_TA[m - 1]} மாதத்தில்"
    elif key == "year":
        y = _int(extra) or t.year
        f, e = datetime(y, 1, 1), min(datetime(y, 12, 31), t)
        return _s(f), _s(e), f"in {y}", f"{y} ஆம் ஆண்டில்"
    elif key == "date":
        f = e = _d(extra)
        return _s(f), _s(e), f"on {f.strftime('%d %b %Y')}", f"{f.strftime('%d-%m-%Y')} அன்று"
    else:
        raise ValueError(key)
    en, ta = PERIOD_LABELS[key]
    return _s(f), _s(e), en, ta


def previous_range(frm, to, key):
    """The period just before, to compare with (this month so far -> the same days of last month)."""
    f, e = _d(frm), _d(to)
    if key == "this_month":
        pf = (f - timedelta(days=1)).replace(day=1)
        last = monthrange(pf.year, pf.month)[1]
        pe = pf.replace(day=min(e.day, last))
    elif key in ("last_month", "month"):
        pe = f - timedelta(days=1)
        pf = pe.replace(day=1)
    elif key in ("this_year", "last_year", "fy", "year"):
        pf = f.replace(year=f.year - 1)
        pe = e.replace(year=e.year - 1, day=min(e.day, monthrange(e.year - 1, e.month)[1]))
    else:
        n = (e - f).days + 1
        pe = f - timedelta(days=1)
        pf = pe - timedelta(days=n - 1)
    return _s(pf), _s(pe)


PREV_LABELS = {"today": ("yesterday", "நேற்று"), "yesterday": ("the day before", "அதற்கு முந்தைய நாள்"),
               "this_week": ("the same days last week", "போன வாரம் இதே நாட்கள்"),
               "last_week": ("the week before", "அதற்கு முந்தைய வாரம்"),
               "this_month": ("the same days last month", "போன மாதம் இதே நாட்கள்"),
               "last_month": ("the month before", "அதற்கு முந்தைய மாதம்"),
               "month": ("the month before", "அதற்கு முந்தைய மாதம்"),
               "this_year": ("the same time last year", "போன வருடம் இதே காலம்"),
               "fy": ("the same time last year", "போன வருடம் இதே காலம்"),
               "year": ("the year before", "அதற்கு முந்தைய வருடம்"),
               "last_year": ("the year before", "அதற்கு முந்தைய வருடம்"),
               "date": ("the day before", "அதற்கு முந்தைய நாள்")}


def prev_label(key):
    return PREV_LABELS.get(key, ("the period before", "முந்தைய காலம்"))


def find_period(q):
    raw = q.text
    m = re.search(r"\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b", raw)
    if m and not re.search(r"[A-Za-z]\s*/\s*" + re.escape(m.group(0)), raw):
        dd, mm, yy = int(m.group(1)), int(m.group(2)), int(m.group(3))
        yy = yy + 2000 if yy < 100 else yy
        try:
            q.used |= {i for i, t in enumerate(q.tokens) if t in (m.group(1), m.group(2), m.group(3))}
            return ("date", _s(datetime(yy, mm, dd)))
        except ValueError:
            pass
    m = re.search(r"(?:^| )(?:last|past|previous|kadandha|pona) (\d{1,4}) (days?|naal|naatkal|months?)(?: |$)", q.norm)
    if not m:
        m = re.search(r"(?:^| )(?:கடந்த|போன) (\d{1,4}) (நா|மாத)", q.norm)
    if m:
        q.used |= _phrase_hit(q, m.group(0).strip())
        unit = m.group(2)
        return ("months" if unit.startswith(("month", "மாத")) else "days", int(m.group(1)))
    for i, tok in enumerate(q.tokens):
        month = None
        for k, name in enumerate(MONTHS):
            if tok == name or (len(tok) >= 3 and tok == name[:3] and tok != "may") or (tok == "sept" and k == 8):
                if tok == "may" and not re.search(r"(?:^| )(?:in|of|for|during|last|this) may(?: |$)|may \d{4}", q.norm):
                    continue
                month = k + 1
                break
        if month is None:
            for k, name in enumerate(MONTHS_TA):
                if tok.startswith(name) and (name != "மே" or tok == "மே"):
                    month = k + 1
                    break
        if month:
            q.used.add(i)
            year = None
            for j in (i + 1, i - 1):
                if 0 <= j < len(q.tokens) and re.fullmatch(r"20\d\d", q.tokens[j]):
                    year = int(q.tokens[j])
                    q.used.add(j)
            return ("month", [month, year])
    for key, en, ta in PERIOD_WORDS:
        for ph in sorted(en + ta, key=lambda p: -len(p.split())):
            h = _phrase_hit(q, ph)
            if h:
                q.used |= h
                return (key, None)
    for i, tok in enumerate(q.tokens):
        if re.fullmatch(r"20\d\d", tok) and 2000 <= int(tok) <= _d(today_str()).year:
            q.used.add(i)
            return ("year", int(tok))
    return None


# ============================================================================================ entities
PRODUCT_COLS = """p.id, p.name, p.name_ta, p.model_no, p.keywords, p.unit, p.pricing_basis, p.price_mode, p.price,
                  p.min_price, p.max_price, p.gst_rate, c.name AS category"""


def find_products(conn, q):
    """Products the question names (by name, Tamil name, model no., keywords or sound). Several when it is not clear
    which one ("plywood" -> every kind of plywood)."""
    words = [(i, q.latin[i]) for i, tok in enumerate(q.tokens)
             if i not in q.used and tok not in STOP and tok not in STOP_TA and not tok.isdigit() and len(q.latin[i]) >= 2]
    if not words:
        return []
    scored = []
    for p in rows(conn, f"""SELECT {PRODUCT_COLS} FROM products p JOIN categories c ON c.id = p.category_id
                            WHERE p.is_active = 1 AND c.is_active = 1 AND c.name NOT LIKE 'Charges'
                            ORDER BY c.sort_order, p.sort_order, p.id"""):
        name_toks = [t for t in _tokenize(p["name"]) if t not in ("and", "with")]
        matched, hits = 0, set()
        for nt in name_toks:
            for i, w in words:
                if i in hits:
                    continue
                if w == nt or (len(w) >= 4 and len(nt) >= 4 and (nt.startswith(w) or w.startswith(nt))) or (
                        has_tamil(q.tokens[i]) and len(nt) >= 3 and alike(q.tokens[i], nt)):
                    matched += 1
                    hits.add(i)
                    break
        score = matched / len(name_toks) + matched * 0.5 if matched and name_toks else 0.0
        extra = " ".join(x for x in (p["model_no"], p["keywords"], p["name_ta"]) if x)
        for et in set(_tokenize(extra)):
            if len(et) < 3:
                continue
            for i, tok in enumerate(q.tokens):
                if i in q.used or i in hits:
                    continue
                if tok == et or (has_tamil(et) and has_tamil(tok) and tok.startswith(ta_stem(et))):
                    score += 0.6
                    hits.add(i)
                    break
        if score >= 1.0:
            scored.append((round(score, 3), p, hits))
    if not scored:
        return []
    top = max(s for s, _, _ in scored)
    best = [x for x in scored if x[0] >= top - 1e-6][:8]
    for _, _, h in best:
        q.used |= h
    out = []
    for _, p, _ in best:
        p["variants"] = rows(conn, "SELECT * FROM variants WHERE product_id = ? AND is_active = 1 ORDER BY sort_order, id",
                             (p["id"],))
        out.append(p)
    if len(out) == 1:  # the type asked for: "18 mm", "premium"
        nums = [t for t in q.tokens if re.fullmatch(r"\d+(\.\d+)?", t)]
        for v in out[0]["variants"]:
            vn = re.findall(r"\d+(?:\.\d+)?", v["name"])
            vt = [t for t in _tokenize(v["name"]) if not t.isdigit() and t not in ("mm", "ft", "inch", "x")]
            if (vn and vn[0] in nums) or (not vn and vt and all(t in q.tokens for t in vt)):
                q.variant = v
                break
    return out


def find_customers(conn, q):
    """Customers (that this person may see) named in the question: by phone, customer number, or name / sound."""
    where, params = scope_sql("c")
    base = f"FROM customers c WHERE c.is_deleted = 0 AND {where}"
    cols = "c.id, c.code, c.name, c.phone, c.whatsapp, c.city"
    for m in re.finditer(r"(?<!\d)(?:\+?91)?(\d{10})(?!\d)", re.sub(r"[\s-]", "", q.text)):
        c = row(conn, f"SELECT {cols} {base} AND c.phone = ?", params + [m.group(1)])
        if c:
            q.used |= {i for i, t in enumerate(q.tokens) if t.isdigit()}
            return [c]
    m = re.search(r"(?:^| )(?:customer|cust|code|id)(?: (?:no|number|id))? (\d{1,6})(?: |$)", q.norm) or re.search(
        r"(?:^| )[a-z]{1,6}(\d{5})(?: |$)", q.norm)
    if m:
        n = int(m.group(1))
        cands = [c for c in rows(conn, f"SELECT {cols} {base} AND c.code LIKE ?", params + [f"%{n:05d}"])
                 if re.search(r"(\d+)$", c["code"]) and int(re.search(r"(\d+)$", c["code"]).group(1)) == n]
        if cands:
            return cands
    words = []
    for i, tok in enumerate(q.tokens):
        if (i in q.used or tok in STOP or tok in STOP_TA or tok in ALL_INTENT_WORDS or tok in NOT_NAMES
                or tok in PRONOUNS or tok in THIS_WORDS or tok.isdigit() or len(tok) < 3):
            continue
        if has_tamil(tok) and tok.startswith(TA_INTENT_STEMS):
            continue
        forms = {tok, strip_ta(tok)}
        words.append((i, has_tamil(tok), {to_latin(f) if has_tamil(f) else f for f in forms} | forms))
    if not words:
        return []
    scored = []
    for c in rows(conn, f"SELECT {cols} {base} ORDER BY c.id DESC LIMIT 20000", params):
        name_toks = [to_latin(t) if has_tamil(t) else t for t in _tokenize(c["name"])]
        score, hits = 0.0, set()
        for i, tamil, forms in words:
            best = 0.0
            for w in forms:
                if has_tamil(w):
                    continue
                for nt in name_toks:
                    if w == nt:
                        best = max(best, 3.0)
                    elif len(w) >= 3 and nt.startswith(w):
                        best = max(best, 2.0)
                    elif len(w) >= 3 and len(nt) >= 3 and alike(w, nt):
                        best = max(best, 2.2 if (tamil or (len(w) >= 5 and len(nt) >= 5)) else 1.2)
            if best:
                score += best
                hits.add(i)
        if score >= 2.0:
            scored.append((score, c, hits))
    if not scored:
        return []
    top = max(s for s, _, _ in scored)
    best = sorted([x for x in scored if x[0] >= top - 1e-6], key=lambda x: x[1]["name"].lower())
    for _, _, h in best[:1]:
        q.used |= h
    return [c for _, c, _ in best[:8]]


def visible_customer(conn, cid):
    cid = _int(cid)
    if not cid:
        return None
    where, params = scope_sql("c")
    return row(conn, f"""SELECT c.id, c.code, c.name, c.phone, c.whatsapp, c.city FROM customers c
                        WHERE c.id = ? AND c.is_deleted = 0 AND {where}""", [cid] + params)


def product_by_id(conn, pid, vid=None):
    p = row(conn, f"SELECT {PRODUCT_COLS} FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?",
            (_int(pid),))
    if not p:
        return None, None
    p["variants"] = rows(conn, "SELECT * FROM variants WHERE product_id = ? AND is_active = 1 ORDER BY sort_order, id",
                         (p["id"],))
    return p, next((x for x in p["variants"] if x["id"] == _int(vid)), None)


def _doc_scope(alias):
    if has_perm("perm_view_all_customers"):
        return "1=1", []
    return f"{alias}.created_by = ?", [g.user["id"]]


def load_doc(conn, kind, doc_id=None, number=None, short=None):
    """An invoice / estimate this person may see — by id, full number (INV/26-27/0012) or short number (12)."""
    table, date_col = ("invoices", "invoice_date") if kind == "invoice" else ("estimates", "estimate_date")
    where, params = _doc_scope("d")
    extra = "" if kind == "invoice" else " AND d.is_deleted = 0"
    base = f"""SELECT d.*, c.phone AS c_phone, c.whatsapp AS c_whatsapp FROM {table} d
               JOIN customers c ON c.id = d.customer_id WHERE {where}{extra}"""
    if doc_id:
        return row(conn, base + " AND d.id = ?", params + [_int(doc_id)])
    if number:
        return row(conn, base + " AND UPPER(d.number) = ?", params + [number.upper()])
    if short:
        return row(conn, base + f" AND d.number LIKE ? ORDER BY d.{date_col} DESC, d.id DESC LIMIT 1",
                   params + [f"%/{short:04d}"])
    return None


def find_doc(conn, q):
    """"bill 12", "invoice no 12", "estimate 5", "INV/26-27/0012" -> (kind, document)."""
    for m in re.finditer(r"[A-Za-z]{1,10}\s*/\s*\d{2}-\d{2}\s*/\s*\d{1,6}", q.text):
        number = re.sub(r"\s+", "", m.group(0))
        for kind in ("invoice", "estimate"):
            d = load_doc(conn, kind, number=number)
            if d:
                q.used |= set(range(len(q.tokens)))
                return kind, d
    pats = [("invoice", r"(?:^| )(bill|bills|invoice|invoices|inv|பில்|பில்லு|இன்வாய்ஸ்)(?: (?:no|number|num|nos|எண்))? (\d{1,5})(?: |$)"),
            ("estimate", r"(?:^| )(estimate|estimates|est|estimation|quotation|quote|மதிப்பீடு|எஸ்டிமேட்|கொட்டேஷன்)(?: (?:no|number|num|எண்))? (\d{1,5})(?: |$)")]
    for kind, pat in pats:
        m = re.search(pat, q.norm)
        if m and int(m.group(2)) > 0:
            d = load_doc(conn, kind, short=int(m.group(2)))
            if d:
                q.used |= _phrase_hit(q, m.group(0).strip())
                return kind, d
    return None


def parse_page(page):
    """The page on screen: ("customer"|"invoice"|"estimate", id) or (None, path)."""
    path = str(page or "").lstrip("#").split("?")[0] or "/"
    m = re.match(r"^/(customers|invoices|estimates)/(\d+)$", path)
    if m:
        return {"customers": "customer", "invoices": "invoice", "estimates": "estimate"}[m.group(1)], int(m.group(2)), path
    return None, None, path


def refers_this(q):
    return any(t in THIS_WORDS or t in PRONOUNS for i, t in enumerate(q.tokens) if i not in q.used)


def detect_howto(q):
    if any(_phrase_hit(q, m) for m in HOWTO_EN):
        return True
    return any(t.startswith(TA_HOW) for t in q.tokens) and any(t.startswith(TA_DO) for t in q.tokens)


def page_help_asked(q):
    """"What is this page?", "what can I do here?", "இந்த பக்கம் என்ன?" (not "open the bills page")."""
    place = any(t in ("page", "screen", "here") or t.startswith(("பக்கம", "இங்க", "திரை")) for t in q.tokens)
    ask = any(t in ("what", "how", "explain", "help", "use", "about", "guide") or t.startswith(
        ("என்ன", "எப்படி", "உதவி", "விளக்க", "பயன்")) for t in q.tokens)
    return place and ask and not _strong_verb(q)


# ============================================================================================ money & words
def group_in(n):
    """Indian digit grouping: 1234567 -> 12,34,567."""
    s = str(abs(int(n)))
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        s = ",".join(parts + [tail])
    return ("-" if n < 0 else "") + s


def _round(v):
    v = float(v or 0)
    return int(v + 0.5) if v >= 0 else -int(-v + 0.5)


def inr(v):
    return "₹" + group_in(_round(v))


def num(v):
    v = float(v or 0)
    if abs(v - round(v)) < 1e-9:
        return group_in(int(round(v)))
    return f"{v:.2f}".rstrip("0").rstrip(".")


def plural(n, word, word_pl=None):
    return f"{n} {word if n == 1 else (word_pl or word + 's')}"


def fd(q, s):
    if not s:
        return ""
    d = _d(s)
    return d.strftime("%d-%m-%Y") if q.lang == "ta" else d.strftime("%d %b %Y")


def spaced_phone(p):
    d = re.sub(r"\D", "", str(p or ""))
    return f"{d[:5]} {d[5:]}" if len(d) == 10 else d


def say_digits(p):
    """For the voice: every digit clear (9 8 7 6 5, 4 3 2 1 0)."""
    d = re.sub(r"\D", "", str(p or ""))
    return " ".join(d[:5]) + ", " + " ".join(d[5:]) if len(d) == 10 else " ".join(d)


BASIS = {"sqft": "sq.ft", "cft": "cu.ft", "rft": "r.ft"}


def qty_text(qty, unit, measure=None, basis=None):
    s = f"{num(qty)} {unit}"
    if BASIS.get(basis) and measure:
        s += f" ({num(measure)} {BASIS[basis]})"
    return s


def change_text(q, cur, prev, pl_en, pl_ta):
    """"up 12% on last month" (or "" when there is nothing to compare)."""
    if prev is None or (not prev and not cur):
        return ""
    if not prev:
        return q.t(f"There was nothing {pl_en} to compare with.", f"{pl_ta} ஒப்பிட எதுவும் இல்லை.")
    pct = _round((cur - prev) * 100 / prev)
    if pct == 0:
        return q.t(f"About the same as {pl_en} ({inr(prev)}).", f"{pl_ta} ({inr(prev)}) உடன் கிட்டத்தட்ட சமம்.")
    up = pct > 0
    return q.t(f"That is {'up' if up else 'down'} {abs(pct)}% on {pl_en} ({inr(prev)}).",
               f"{pl_ta} ({inr(prev)}) உடன் ஒப்பிடும்போது {abs(pct)}% {'அதிகம்' if up else 'குறைவு'}.")


INV_STATUS = {"unpaid": ("not paid yet", "இன்னும் செலுத்தப்படவில்லை"), "partial": ("part paid", "பகுதி செலுத்தப்பட்டது"),
              "paid": ("fully paid", "முழுவதும் செலுத்தப்பட்டது"), "cancelled": ("cancelled", "ரத்து செய்யப்பட்டது")}
EST_STATUS = {"open": ("open", "திறந்த நிலையில்"), "converted": ("made into a bill", "பில் ஆக்கப்பட்டது"),
              "cancelled": ("cancelled", "ரத்து செய்யப்பட்டது")}


# ============================================================================================ who may see what
def _emp():
    """Staff without the full-reports permission see only their own figures (same rule as Reports / Home)."""
    return None if has_perm("perm_view_reports") else g.user["id"]


def _uid(customer_level):
    if customer_level:  # a customer's own bills: the same visibility as the app (all customers, or only mine)
        return None if has_perm("perm_view_all_customers") else g.user["id"]
    return _emp()


def _inv(alias="i", customer_level=False):
    c, p = [f"{alias}.status <> 'cancelled'"], []
    uid = _uid(customer_level)
    if uid:
        c.append(f"{alias}.created_by = ?")
        p.append(uid)
    return c, p


def _pay(alias="p", customer_level=False):
    c, p = [f"{alias}.is_void = 0"], []
    uid = _uid(customer_level)
    if uid:
        c.append(f"{alias}.created_by = ?")
        p.append(uid)
    return c, p


def _est(alias="e", customer_level=False):
    c, p = [f"{alias}.is_deleted = 0"], []
    uid = _uid(customer_level)
    if uid:
        c.append(f"{alias}.created_by = ?")
        p.append(uid)
    return c, p


def W(c):
    return " AND ".join(c)


# ============================================================================================ facts
def sales_totals(conn, frm, to, customer_id=None):
    c, p = _inv("i", customer_level=bool(customer_id))
    if customer_id:
        c.append("i.customer_id = ?")
        p.append(customer_id)
    return row(conn, f"""SELECT COUNT(*) AS bills, COALESCE(SUM(i.grand_total),0) AS total,
        COALESCE(SUM(i.taxable_amount),0) AS taxable, COALESCE(SUM(i.total_tax),0) AS tax,
        COALESCE(SUM(i.cgst),0) AS cgst, COALESCE(SUM(i.sgst),0) AS sgst, COALESCE(SUM(i.igst),0) AS igst,
        COALESCE(SUM(i.amount_paid),0) AS paid, COALESCE(SUM(i.balance),0) AS balance
        FROM invoices i WHERE {W(c)} AND i.invoice_date BETWEEN ? AND ?""", p + [frm, to])


def payments_by_method(conn, frm, to, customer_id=None):
    c, p = _pay("p", customer_level=bool(customer_id))
    c.append("substr(p.paid_at,1,10) BETWEEN ? AND ?")
    p += [frm, to]
    if customer_id:
        c.append("p.customer_id = ?")
        p.append(customer_id)
    return rows(conn, f"""SELECT p.method, COUNT(*) AS n, COALESCE(SUM(p.amount),0) AS total FROM payments p
                         WHERE {W(c)} GROUP BY p.method ORDER BY total DESC""", p)


def dues_summary(conn):
    today = today_str()
    c, p = _inv()
    c.append("i.status IN ('unpaid','partial')")
    tot = row(conn, f"""SELECT COUNT(*) AS n, COALESCE(SUM(i.balance),0) AS total,
        COALESCE(SUM(CASE WHEN i.due_date < ? THEN i.balance ELSE 0 END),0) AS overdue,
        COALESCE(SUM(CASE WHEN i.due_date < ? THEN 1 ELSE 0 END),0) AS overdue_n,
        COALESCE(SUM(CASE WHEN i.due_date IS NULL OR i.due_date >= ? THEN i.balance ELSE 0 END),0) AS not_due,
        COALESCE(SUM(CASE WHEN i.due_date < ? AND i.due_date >= ? THEN i.balance ELSE 0 END),0) AS late_30,
        COALESCE(SUM(CASE WHEN i.due_date < ? AND i.due_date >= ? THEN i.balance ELSE 0 END),0) AS late_60,
        COALESCE(SUM(CASE WHEN i.due_date < ? THEN i.balance ELSE 0 END),0) AS late_more
        FROM invoices i WHERE {W(c)}""",
               [today, today, today, today, _ago(30), _ago(30), _ago(60), _ago(60)] + p)
    top = rows(conn, f"""SELECT i.customer_id AS id, MAX(i.bill_name) AS name, MAX(cu.phone) AS phone,
        MAX(cu.whatsapp) AS whatsapp, COUNT(*) AS bills, SUM(i.balance) AS balance,
        SUM(CASE WHEN i.due_date < ? THEN i.balance ELSE 0 END) AS overdue,
        MIN(CASE WHEN i.due_date < ? THEN i.due_date END) AS oldest_due
        FROM invoices i JOIN customers cu ON cu.id = i.customer_id WHERE {W(c)}
        GROUP BY i.customer_id ORDER BY overdue DESC, balance DESC LIMIT 8""", [today, today] + p)
    return tot, top


def _ago(days):
    return _s(_d(today_str()) - timedelta(days=days))


def estimate_stats(conn, frm, to, customer_id=None):
    today = today_str()
    c, p = _est("e", customer_level=bool(customer_id))
    if customer_id:
        c.append("e.customer_id = ?")
        p.append(customer_id)
    s = row(conn, f"""SELECT COUNT(*) AS n, COALESCE(SUM(e.grand_total),0) AS value,
        COALESCE(SUM(CASE WHEN e.status='converted' THEN 1 ELSE 0 END),0) AS converted,
        COALESCE(SUM(CASE WHEN e.status='open' THEN 1 ELSE 0 END),0) AS open
        FROM estimates e WHERE {W(c)} AND e.estimate_date BETWEEN ? AND ?""", p + [frm, to])
    s["rate"] = _round(s["converted"] * 100 / s["n"]) if s["n"] else 0
    s["expiring"] = rows(conn, f"""SELECT e.id, e.number, e.bill_name, e.grand_total, e.valid_until, e.customer_id
        FROM estimates e WHERE {W(c)} AND e.status = 'open' AND e.valid_until BETWEEN ? AND ?
        ORDER BY e.valid_until, e.grand_total DESC LIMIT 8""", p + [today, _s(_d(today) + timedelta(days=3))])
    s["pipeline"] = scalar(conn, f"""SELECT COALESCE(SUM(e.grand_total),0) FROM estimates e WHERE {W(c)}
        AND e.status = 'open' AND (e.valid_until IS NULL OR e.valid_until >= ?)""", p + [today]) or 0
    s["biggest_open"] = rows(conn, f"""SELECT e.id, e.number, e.bill_name, e.grand_total, e.estimate_date, e.valid_until
        FROM estimates e WHERE {W(c)} AND e.status = 'open' AND (e.valid_until IS NULL OR e.valid_until >= ?)
        ORDER BY e.grand_total DESC LIMIT 5""", p + [today])
    return s


def top_products(conn, frm, to, limit=6):
    c, p = _inv()
    return rows(conn, f"""SELECT it.product_id, it.name, SUM(it.qty) AS qty, MAX(it.unit) AS unit,
        SUM(it.measure) AS measure, MAX(it.pricing_basis) AS basis, ROUND(SUM(it.total),2) AS total,
        COUNT(DISTINCT i.id) AS bills FROM doc_items it JOIN invoices i ON it.doc_type = 'invoice' AND it.doc_id = i.id
        WHERE {W(c)} AND i.invoice_date BETWEEN ? AND ? AND it.kind = 'goods'
        GROUP BY it.product_id, it.name ORDER BY total DESC LIMIT ?""", p + [frm, to, limit])


def inactive_customers(conn, days=90, limit=5):
    """Regular customers (2+ bills) who have not bought for `days` days."""
    c, p = _inv()
    return rows(conn, f"""SELECT i.customer_id AS id, MAX(i.bill_name) AS name, COUNT(*) AS bills,
        MAX(i.invoice_date) AS last, ROUND(SUM(i.grand_total)) AS total FROM invoices i WHERE {W(c)}
        GROUP BY i.customer_id HAVING COUNT(*) >= 2 AND MAX(i.invoice_date) < ?
        ORDER BY total DESC LIMIT ?""", p + [_ago(days), limit])


def unpriced_products(conn):
    out = []
    for p in rows(conn, """SELECT p.id, p.name, p.price_mode, p.price, p.min_price, p.max_price, c.name AS category
                          FROM products p JOIN categories c ON c.id = p.category_id
                          WHERE p.is_active = 1 AND c.is_active = 1 AND c.name NOT LIKE 'Charges'
                          ORDER BY c.sort_order, p.sort_order, p.id"""):
        vs = rows(conn, "SELECT * FROM variants WHERE product_id = ? AND is_active = 1", (p["id"],))

        def ok(src, p=p):
            price, mn, mx = price_source(p, src)
            return price is not None if p["price_mode"] == "fixed" else (mn is not None and mx is not None)
        if not (any(ok(v) for v in vs) if vs else ok(None)):
            out.append(p)
    return out


def reminder_text(q, name, amount):
    if not hasattr(g, "_agent_shop"):
        g._agent_shop = get_settings(get_db()).get("company_name") or "our shop"
    shop = g._agent_shop
    return q.t(f"Dear {name}, a friendly reminder from {shop}: {inr(amount)} is pending on your bills. "
               f"Kindly arrange the payment. Thank you.",
               f"அன்புள்ள {name}, {shop} — உங்கள் பில்களில் {inr(amount)} நிலுவையில் உள்ளது. "
               f"தயவுசெய்து செலுத்தவும். நன்றி.")


def customer_balance(conn, cid):
    c, p = _inv("i", customer_level=True)
    return scalar(conn, f"""SELECT COALESCE(SUM(i.balance),0) FROM invoices i WHERE {W(c)}
                           AND i.status IN ('unpaid','partial') AND i.customer_id = ?""", p + [cid]) or 0


def customer_actions(q, r, c, balance=None):
    r.action(q.t("Open customer", "வாடிக்கையாளர் பக்கம்"), href=f"#/customers/{c['id']}", icon="user")
    r.action(q.t("New estimate", "புதிய மதிப்பீடு"), href=f"#/estimates/new?customer={c['id']}", icon="plus")
    if c.get("phone"):
        r.action(q.t("Call", "அழை"), href=f"tel:{c['phone']}", icon="phone")
        wa_phone = c.get("whatsapp") or c["phone"]
        if balance and balance > 0:
            r.action(q.t("WhatsApp reminder", "வாட்ஸ்அப் நினைவூட்டல்"), icon="chat",
                     wa={"phone": wa_phone, "text": reminder_text(q, c["name"], balance)})
        else:
            r.action("WhatsApp", icon="chat", wa={"phone": wa_phone, "text": q.t(f"Hello {c['name']}, ", f"வணக்கம் {c['name']}, ")})


# ============================================================================================ answers
def a_sales(conn, q, r):
    key, frm, to, en, ta = q.period
    if q.products:
        return a_product_sales(conn, q, r)
    if q.customer:
        c = q.customer
        s = sales_totals(conn, frm, to, c["id"])
        r.say = q.t(f"{c['name']} bought {inr(s['total'])} in {plural(s['bills'], 'bill')} {en}.",
                    f"{c['name']} {ta} {s['bills']} பில்களில் {inr(s['total'])} வாங்கினார்.")
        if s["bills"]:
            r.say += " " + q.t(f"Paid {inr(s['paid'])}, balance {inr(s['balance'])}.",
                               f"செலுத்தியது {inr(s['paid'])}, பாக்கி {inr(s['balance'])}.")
        r.stats([(q.t("Bought", "வாங்கியது"), inr(s["total"]), q.t(plural(s["bills"], "bill"), f"{s['bills']} பில்கள்")),
                 (q.t("Paid", "செலுத்தியது"), inr(s["paid"]), ""),
                 (q.t("Balance", "பாக்கி"), inr(s["balance"]), "", "danger" if s["balance"] else "")])
        c2, p2 = _inv("i", customer_level=True)
        bills = rows(conn, f"""SELECT i.id, i.number, i.invoice_date, i.grand_total, i.status FROM invoices i
                              WHERE {W(c2)} AND i.customer_id = ? AND i.invoice_date BETWEEN ? AND ?
                              ORDER BY i.invoice_date DESC, i.id DESC LIMIT 6""", p2 + [c["id"], frm, to])
        if bills:
            r.listing(q.t("Bills", "பில்கள்"), [{"title": b["number"], "sub": fd(q, b["invoice_date"]) + " · " + q.t(*INV_STATUS[b["status"]]),
                                                 "value": inr(b["grand_total"]), "href": f"#/invoices/{b['id']}"} for b in bills])
        customer_actions(q, r, c, s["balance"])
        r.suggest(q.t(f"{c['name']} balance", f"{c['name']} பாக்கி"))
        return
    s = sales_totals(conn, frm, to)
    prev = None
    if key != "all":
        pf, pt = previous_range(frm, to, key)
        prev = sales_totals(conn, pf, pt)["total"]
    pl_en, pl_ta = prev_label(key)
    r.say = q.t(f"{'Your sales' if q.mine else 'Sales'} {en}: {inr(s['total'])} from {plural(s['bills'], 'bill')}.",
                f"{ta} {'உங்கள் விற்பனை' if q.mine else 'விற்பனை'}: {inr(s['total'])}, {s['bills']} பில்கள்.")
    if prev is not None:
        r.say += " " + change_text(q, s["total"], prev, pl_en, pl_ta)
    if q.profit:
        r.say = q.t("Profit needs purchase costs, which this app does not keep, so here are the sales. ",
                    "லாபம் கணக்கிட கொள்முதல் விலை தேவை; அது இந்த செயலியில் இல்லை. எனவே விற்பனை விவரம்: ") + r.say
    t = _d(to)
    if key == "this_month" and s["total"] and 3 <= t.day < monthrange(t.year, t.month)[1]:
        proj = s["total"] / t.day * monthrange(t.year, t.month)[1]
        r.say += " " + q.t(f"At this pace the month should end near {inr(proj)}.",
                           f"இதே வேகத்தில் இந்த மாதம் சுமார் {inr(proj)} ஆகும்.")
    avg = s["total"] / s["bills"] if s["bills"] else 0
    r.stats([(q.t("Sales", "விற்பனை"), inr(s["total"]), q.t(plural(s["bills"], "bill"), f"{s['bills']} பில்கள்")),
             (q.t("Average bill", "சராசரி பில்"), inr(avg), ""),
             (q.t("Received on these bills", "இந்த பில்களில் வசூல்"), inr(s["paid"]), ""),
             (q.t("Before", "முந்தைய"), inr(prev) if prev is not None else "—", pl_en if q.lang == "en" else pl_ta)])
    c, p = _inv()
    days = (_d(to) - _d(frm)).days
    if 0 < days <= 62:
        series = rows(conn, f"""SELECT i.invoice_date AS d, ROUND(SUM(i.grand_total)) AS v FROM invoices i
                               WHERE {W(c)} AND i.invoice_date BETWEEN ? AND ? GROUP BY i.invoice_date
                               ORDER BY i.invoice_date""", p + [frm, to])
        if len(series) >= 2:
            best = max(series, key=lambda x: x["v"])
            r.say += " " + q.t(f"Best day: {_d(best['d']).strftime('%d %b')} with {inr(best['v'])}.",
                               f"சிறந்த நாள்: {_d(best['d']).strftime('%d-%m')} — {inr(best['v'])}.")
            r.bars(q.t("Sales by day", "நாள் வாரியாக விற்பனை"),
                   [{"label": _d(x["d"]).strftime("%d %b"), "short": _d(x["d"]).strftime("%d"), "value": x["v"]} for x in series])
    elif days > 62:
        series = rows(conn, f"""SELECT substr(i.invoice_date,1,7) AS m, ROUND(SUM(i.grand_total)) AS v FROM invoices i
                               WHERE {W(c)} AND i.invoice_date BETWEEN ? AND ? GROUP BY m ORDER BY m""", p + [frm, to])
        if len(series) >= 2:
            r.bars(q.t("Sales by month", "மாத வாரியாக விற்பனை"),
                   [{"label": x["m"], "short": MONTHS[int(x["m"][5:7]) - 1][:3].title(), "value": x["v"]} for x in series[-24:]])
    r.action(q.t("Open bills", "பில்கள்"), href="#/invoices", icon="receipt")
    r.action(q.t("Open reports", "அறிக்கைகள்"), href="#/reports", icon="chart")
    r.suggest(q.t(f"Money received {en}", f"{ta} வசூல்"), q.t(f"Top products {en}", f"{ta} அதிகம் விற்ற பொருட்கள்"),
              q.t("Sales last month", "போன மாதம் விற்பனை") if key != "last_month" else q.t("Sales this month", "இந்த மாதம் விற்பனை"))


def a_product_sales(conn, q, r):
    key, frm, to, en, ta = q.period
    c, prm = _inv()
    ids = [p["id"] for p in q.products]
    data = rows(conn, f"""SELECT it.product_id, MAX(it.name) AS name, MAX(it.unit) AS unit, MAX(it.pricing_basis) AS basis,
        COUNT(DISTINCT i.id) AS bills, COALESCE(SUM(it.qty),0) AS qty, COALESCE(SUM(it.measure),0) AS measure,
        COALESCE(SUM(it.total),0) AS total FROM doc_items it JOIN invoices i ON it.doc_type = 'invoice' AND it.doc_id = i.id
        WHERE it.product_id IN ({','.join('?' * len(ids))}) AND {W(c)} AND i.invoice_date BETWEEN ? AND ?
        GROUP BY it.product_id ORDER BY total DESC""", ids + prm + [frm, to])
    if len(q.products) == 1:
        p = q.products[0]
        d = data[0] if data else {"bills": 0, "qty": 0, "measure": 0, "total": 0, "unit": p["unit"], "basis": p["pricing_basis"]}
        if not d["bills"]:
            r.say = q.t(f"No {p['name']} was sold {en}.", f"{ta} {p['name']} விற்கவில்லை.")
        else:
            qt = qty_text(d["qty"], d["unit"], d["measure"], d["basis"])
            r.say = q.t(f"{p['name']} {en}: {qt} sold for {inr(d['total'])} in {plural(d['bills'], 'bill')}.",
                        f"{ta} {p['name']}: {qt}, மொத்தம் {inr(d['total'])} ({d['bills']} பில்கள்).")
            r.stats([(q.t("Sold", "விற்றது"), qt, ""), (q.t("Amount", "தொகை"), inr(d["total"]), ""),
                     (q.t("Bills", "பில்கள்"), str(d["bills"]), "")])
        r.suggest(q.t(f"Price of {p['name']}", f"{p['name']} விலை"))
    else:
        total = sum(x["total"] for x in data)
        names = ", ".join(p["name"] for p in q.products[:3])
        if not data:
            r.say = q.t(f"None of these were sold {en}: {names}.", f"{ta} இவை எதுவும் விற்கவில்லை: {names}.")
        else:
            r.say = q.t(f"{en.capitalize()}: {inr(total)} in all. Most: {data[0]['name']} ({inr(data[0]['total'])}).",
                        f"{ta} மொத்தம் {inr(total)}. அதிகம்: {data[0]['name']} ({inr(data[0]['total'])}).")
            r.listing(q.t(f"Sales {en}", f"{ta} விற்பனை"),
                      [{"title": x["name"], "sub": qty_text(x["qty"], x["unit"], x["measure"], x["basis"]) + " · " + q.t(plural(x["bills"], "bill"), f"{x['bills']} பில்கள்"),
                        "value": inr(x["total"])} for x in data])
    r.suggest(q.t(f"Top products {en}", f"{ta} அதிகம் விற்ற பொருட்கள்"))


def a_collections(conn, q, r):
    key, frm, to, en, ta = q.period
    if q.customer:
        c = q.customer
        cc, pp = _pay("p", customer_level=True)
        pays = rows(conn, f"""SELECT p.receipt_no, p.amount, p.method, p.paid_at, p.invoice_id FROM payments p
                             WHERE {W(cc)} AND p.customer_id = ? AND substr(p.paid_at,1,10) BETWEEN ? AND ?
                             ORDER BY p.paid_at DESC LIMIT 8""", pp + [c["id"], frm, to])
        total = sum(x["amount"] for x in pays)
        bal = customer_balance(conn, c["id"])
        if not pays:
            r.say = q.t(f"No payments from {c['name']} {en}.", f"{ta} {c['name']} இடமிருந்து பணம் வரவில்லை.")
        else:
            r.say = q.t(f"{c['name']} paid {inr(total)} {en}; the last payment was {inr(pays[0]['amount'])} on {fd(q, pays[0]['paid_at'])}.",
                        f"{c['name']} {ta} {inr(total)} செலுத்தினார்; கடைசியாக {fd(q, pays[0]['paid_at'])} அன்று {inr(pays[0]['amount'])}.")
            r.listing(q.t("Payments", "வரவுகள்"), [{"title": x["receipt_no"], "sub": fd(q, x["paid_at"]) + " · " + x["method"],
                                                     "value": inr(x["amount"]), "href": f"#/invoices/{x['invoice_id']}" if x["invoice_id"] else None} for x in pays])
        r.say += " " + (q.t(f"Still to pay: {inr(bal)}.", f"இன்னும் பாக்கி: {inr(bal)}.") if bal else q.t("Nothing is due now.", "இப்போது பாக்கி இல்லை."))
        customer_actions(q, r, c, bal)
        return
    by = payments_by_method(conn, frm, to)
    total, n = sum(x["total"] for x in by), sum(x["n"] for x in by)
    prev = None
    if key != "all":
        pf, pt = previous_range(frm, to, key)
        prev = sum(x["total"] for x in payments_by_method(conn, pf, pt))
    pl_en, pl_ta = prev_label(key)
    r.say = q.t(f"Money received {en}: {inr(total)} in {plural(n, 'payment')}.", f"{ta} வசூல்: {inr(total)}, {n} வரவுகள்.")
    if by:
        r.say += " " + q.t(f"Most came by {by[0]['method']} ({inr(by[0]['total'])}).",
                           f"அதிகம் {by[0]['method']} மூலம் ({inr(by[0]['total'])}).")
    if prev is not None:
        r.say += " " + change_text(q, total, prev, pl_en, pl_ta)
    r.stats([(q.t("Received", "வசூல்"), inr(total), q.t(plural(n, "payment"), f"{n} வரவுகள்")),
             (q.t("Before", "முந்தைய"), inr(prev) if prev is not None else "—", pl_en if q.lang == "en" else pl_ta)]
            + [(x["method"], inr(x["total"]), str(x["n"])) for x in by[:4]])
    r.action(q.t("Open payments", "பணம் வரவு"), href="#/payments", icon="wallet")
    r.suggest(q.t("Who owes money?", "யார் பாக்கி வைத்திருக்கிறார்கள்?"), q.t(f"Sales {en}", f"{ta} விற்பனை"))


def a_dues(conn, q, r):
    today = today_str()
    if q.customer:
        cu = q.customer
        c, p = _inv("i", customer_level=True)
        c.append("i.status IN ('unpaid','partial')")
        bills = rows(conn, f"""SELECT i.id, i.number, i.invoice_date, i.due_date, i.balance, i.grand_total FROM invoices i
                              WHERE {W(c)} AND i.customer_id = ? ORDER BY i.invoice_date, i.id""", p + [cu["id"]])
        total = sum(b["balance"] for b in bills)
        if not bills:
            r.say = q.t(f"{cu['name']} has nothing to pay. All bills are settled.",
                        f"{cu['name']} எந்த பாக்கியும் இல்லை. எல்லா பில்களும் செலுத்தப்பட்டன.")
        else:
            late = [b for b in bills if b["due_date"] and b["due_date"] < today]
            r.say = q.t(f"{cu['name']} owes {inr(total)} on {plural(len(bills), 'bill')}.",
                        f"{cu['name']} {len(bills)} பில்களில் {inr(total)} பாக்கி.")
            if late:
                days = (_d(today) - _d(min(b["due_date"] for b in late))).days
                r.say += " " + q.t(f"{inr(sum(b['balance'] for b in late))} of it is overdue, the oldest by {plural(days, 'day')}.",
                                   f"இதில் {inr(sum(b['balance'] for b in late))} காலதாமதம் ({days} நாட்கள்).")
            r.listing(q.t("Unpaid bills", "செலுத்தப்படாத பில்கள்"),
                      [{"title": b["number"], "sub": fd(q, b["invoice_date"]) + (q.t(" · due ", " · கெடு ") + fd(q, b["due_date"]) if b["due_date"] else ""),
                        "value": inr(b["balance"]), "href": f"#/invoices/{b['id']}", "tone": "danger" if b in late else ""} for b in bills[:10]])
        customer_actions(q, r, cu, total)
        return
    tot, top = dues_summary(conn)
    if not tot["n"]:
        r.say = q.t("Nobody owes money right now. All bills are paid.", "இப்போது யாரும் பாக்கி வைக்கவில்லை. எல்லா பில்களும் செலுத்தப்பட்டன.")
        return
    r.say = q.t(f"Customers owe {inr(tot['total'])} on {plural(tot['n'], 'bill')}.",
                f"மொத்த பாக்கி {inr(tot['total'])} ({tot['n']} பில்கள்).")
    if tot["overdue"]:
        r.say += " " + q.t(f"{inr(tot['overdue'])} of it is overdue.", f"இதில் {inr(tot['overdue'])} காலதாமதம்.")
    if top:
        r.say += " " + q.t(f"Most is with {top[0]['name']}: {inr(top[0]['balance'])}.",
                           f"அதிக பாக்கி: {top[0]['name']} — {inr(top[0]['balance'])}.")
    r.stats([(q.t("To collect", "வசூலிக்க வேண்டியது"), inr(tot["total"]), q.t(plural(tot["n"], "bill"), f"{tot['n']} பில்கள்")),
             (q.t("Not yet due", "கெடு வரவில்லை"), inr(tot["not_due"]), ""),
             (q.t("1–30 days late", "1–30 நாள் தாமதம்"), inr(tot["late_30"]), "", "warn" if tot["late_30"] else ""),
             (q.t("Over 30 days late", "30 நாளுக்கு மேல்"), inr(tot["late_60"] + tot["late_more"]), "", "danger" if tot["late_60"] + tot["late_more"] else "")])
    r.listing(q.t("Who owes the most", "அதிக பாக்கி வைத்திருப்பவர்கள்"),
              [{"title": x["name"], "sub": q.t(plural(x["bills"], "bill"), f"{x['bills']} பில்கள்")
                + (q.t(f" · {(_d(today) - _d(x['oldest_due'])).days} days late", f" · {(_d(today) - _d(x['oldest_due'])).days} நாள் தாமதம்") if x["oldest_due"] else ""),
                "value": inr(x["balance"]), "href": f"#/customers/{x['id']}", "tone": "danger" if x["oldest_due"] else "",
                "wa": {"phone": x["whatsapp"] or x["phone"], "text": reminder_text(q, x["name"], x["balance"])} if (x["whatsapp"] or x["phone"]) else None}
               for x in top[:6]])
    r.action(q.t("Open bills to collect", "வசூலிக்க வேண்டிய பில்கள்"), href="#/invoices?status=due", icon="receipt")
    if top:
        r.suggest(q.t(f"{top[0]['name']} balance", f"{top[0]['name']} பாக்கி"))
    r.suggest(q.t("Money received this month", "இந்த மாதம் வசூல்"))


def a_top_products(conn, q, r):
    key, frm, to, en, ta = q.period
    top = top_products(conn, frm, to)
    if not top:
        r.say = q.t(f"No products were sold {en}.", f"{ta} எந்த பொருளும் விற்கவில்லை.")
        return
    r.say = q.t(f"Best seller {en}: {top[0]['name']}, {inr(top[0]['total'])}.",
                f"{ta} அதிகம் விற்றது: {top[0]['name']}, {inr(top[0]['total'])}.")
    if len(top) > 1:
        r.say += " " + q.t(f"Then {top[1]['name']} ({inr(top[1]['total'])}).", f"அடுத்து {top[1]['name']} ({inr(top[1]['total'])}).")
    r.listing(q.t(f"Top products {en}", f"{ta} அதிகம் விற்ற பொருட்கள்"),
              [{"title": f"{k + 1}. {x['name']}", "sub": qty_text(x["qty"], x["unit"], x["measure"], x["basis"]) + " · " + q.t(plural(x["bills"], "bill"), f"{x['bills']} பில்கள்"),
                "value": inr(x["total"])} for k, x in enumerate(top)])
    r.bars(q.t("Share of sales", "விற்பனை பங்கு"), [{"label": x["name"], "short": x["name"][:8], "value": _round(x["total"])} for x in top])
    r.suggest(q.t(f"Top customers {en}", f"{ta} முக்கிய வாடிக்கையாளர்கள்"), q.t(f"Sales {en}", f"{ta} விற்பனை"))


def a_top_customers(conn, q, r):
    key, frm, to, en, ta = q.period
    c, p = _inv()
    top = rows(conn, f"""SELECT i.customer_id AS id, MAX(i.bill_name) AS name, COUNT(*) AS bills,
        ROUND(SUM(i.grand_total),2) AS total, ROUND(SUM(i.balance),2) AS balance FROM invoices i
        WHERE {W(c)} AND i.invoice_date BETWEEN ? AND ? GROUP BY i.customer_id ORDER BY total DESC LIMIT 6""", p + [frm, to])
    if not top:
        r.say = q.t(f"No bills {en} yet.", f"{ta} இன்னும் பில்கள் இல்லை.")
        return
    r.say = q.t(f"Top customer {en}: {top[0]['name']} with {inr(top[0]['total'])} in {plural(top[0]['bills'], 'bill')}.",
                f"{ta} முக்கிய வாடிக்கையாளர்: {top[0]['name']} — {inr(top[0]['total'])} ({top[0]['bills']} பில்கள்).")
    r.listing(q.t(f"Top customers {en}", f"{ta} முக்கிய வாடிக்கையாளர்கள்"),
              [{"title": f"{k + 1}. {x['name']}", "sub": q.t(plural(x["bills"], "bill"), f"{x['bills']} பில்கள்")
                + (q.t(f" · owes {inr(x['balance'])}", f" · பாக்கி {inr(x['balance'])}") if x["balance"] else ""),
                "value": inr(x["total"]), "href": f"#/customers/{x['id']}"} for k, x in enumerate(top)])
    r.suggest(q.t(f"Top products {en}", f"{ta} அதிகம் விற்ற பொருட்கள்"))


def a_estimates(conn, q, r):
    key, frm, to, en, ta = q.period
    cu = q.customer
    s = estimate_stats(conn, frm, to, cu["id"] if cu else None)
    who = f"{cu['name']}: " if cu else ""
    r.say = q.t(f"{who}{plural(s['n'], 'estimate')} {en} worth {inr(s['value'])}; {s['converted']} became bills ({s['rate']}%).",
                f"{who}{ta} {s['n']} மதிப்பீடுகள், மொத்தம் {inr(s['value'])}; {s['converted']} பில் ஆனது ({s['rate']}%).")
    if s["expiring"]:
        r.say += " " + q.t(f"{plural(len(s['expiring']), 'open estimate')} expire within 3 days — a good time to call.",
                           f"{len(s['expiring'])} மதிப்பீடுகள் 3 நாட்களில் காலாவதியாகும் — அழைக்க நல்ல நேரம்.")
    r.stats([(q.t("Estimates", "மதிப்பீடுகள்"), str(s["n"]), inr(s["value"])),
             (q.t("Became bills", "பில் ஆனது"), f"{s['converted']} ({s['rate']}%)", ""),
             (q.t("Still open", "திறந்தவை"), str(s["open"]), ""),
             (q.t("Open value now", "திறந்த மதிப்பு"), inr(s["pipeline"]), "")])
    if s["expiring"]:
        r.listing(q.t("Expiring soon — follow up", "விரைவில் காலாவதி — தொடர்பு கொள்ளவும்"),
                  [{"title": f"{x['number']} · {x['bill_name']}", "sub": q.t("valid till ", "செல்லுபடி ") + fd(q, x["valid_until"]),
                    "value": inr(x["grand_total"]), "href": f"#/estimates/{x['id']}", "tone": "warn"} for x in s["expiring"]])
    elif s["biggest_open"]:
        r.listing(q.t("Biggest open estimates", "பெரிய திறந்த மதிப்பீடுகள்"),
                  [{"title": f"{x['number']} · {x['bill_name']}", "sub": fd(q, x["estimate_date"]),
                    "value": inr(x["grand_total"]), "href": f"#/estimates/{x['id']}"} for x in s["biggest_open"]])
    if cu:
        customer_actions(q, r, cu, customer_balance(conn, cu["id"]))
    else:
        r.action(q.t("Open estimates", "மதிப்பீடுகள்"), href="#/estimates", icon="file")
    r.suggest(q.t(f"Sales {en}", f"{ta} விற்பனை"))


def requirement_items(c):
    """What a customer asked for (every product; the single req_* fields are the first one)."""
    keys = ("req_product_type", "req_product", "req_size", "req_colour")
    try:
        items = json.loads(c.get("req_items") or "[]")
    except (TypeError, ValueError):
        items = []
    items = [x for x in items if isinstance(x, dict)] if isinstance(items, list) else []
    if not items and (c.get("req_product") or c.get("req_product_type")):
        items = [{k: c.get(k) for k in keys}]
    return [{k: str(x.get(k) or "") for k in keys} for x in items if x.get("req_product") or x.get("req_product_type")]


def a_customer_info(conn, q, r):
    c = q.customer
    if not c:
        r.say = q.t("Which customer? Say the name or the mobile number, for example “Ravi Kumar details”.",
                    "எந்த வாடிக்கையாளர்? பெயர் அல்லது மொபைல் எண் சொல்லுங்கள், உதாரணம் “ரவி குமார் விவரம்”.")
        return
    s = customer_summary(conn, c["id"])
    full = row(conn, "SELECT * FROM customers WHERE id = ?", (c["id"],))
    bal = customer_balance(conn, c["id"])
    last = s.get("last_purchase")
    city = f", {c['city']}" if c.get("city") else ""
    r.say = q.t(f"{c['name']} ({c['code']}){city}. Bought {inr(s['billed'])} in {plural(s['invoices'], 'bill')}"
                + (f", {inr(bal)} still to pay" if bal else ", nothing due") + (f". Last purchase {fd(q, last)}." if last else "."),
                f"{c['name']} ({c['code']}){city}. {s['invoices']} பில்களில் {inr(s['billed'])} வாங்கினார்"
                + (f", பாக்கி {inr(bal)}" if bal else ", பாக்கி இல்லை") + (f". கடைசியாக {fd(q, last)} அன்று வாங்கினார்." if last else "."))
    r.speak = r.say + " " + q.t(f"Mobile: {say_digits(c['phone'])}.", f"மொபைல்: {say_digits(c['phone'])}.")
    r.stats([(q.t("Mobile", "மொபைல்"), spaced_phone(c["phone"]), ""),
             (q.t("Billed", "பில் தொகை"), inr(s["billed"]), q.t(plural(s["invoices"], "bill"), f"{s['invoices']} பில்கள்")),
             (q.t("Balance", "பாக்கி"), inr(bal), "", "danger" if bal else ""),
             (q.t("Estimates", "மதிப்பீடுகள்"), str(s["estimates"]), "")])
    req = requirement_items(full)
    if req:
        r.listing(q.t("Asked for", "தேவை"), [{"title": x["req_product"] or x["req_product_type"],
                                               "sub": " · ".join(v for v in (x["req_size"], x["req_colour"]) if v)} for x in req[:8]])
    customer_actions(q, r, c, bal)
    r.suggest(q.t(f"{c['name']} estimates", f"{c['name']} மதிப்பீடுகள்"), q.t(f"{c['name']} payments", f"{c['name']} வரவுகள்"))


def a_contact(conn, q, r):
    c = q.customer
    if not c:
        r.say = q.t("Whom should I call? Say the customer's name or mobile number.", "யாரை அழைக்க வேண்டும்? வாடிக்கையாளர் பெயர் அல்லது மொபைல் எண் சொல்லுங்கள்.")
        return
    bal = customer_balance(conn, c["id"])
    r.say = q.t(f"{c['name']}: {spaced_phone(c['phone'])}." + (f" {inr(bal)} is pending — tap WhatsApp reminder to send a polite message." if bal else " Tap Call or WhatsApp."),
                f"{c['name']}: {spaced_phone(c['phone'])}." + (f" {inr(bal)} பாக்கி — நினைவூட்டல் அனுப்ப வாட்ஸ்அப் தொடுங்கள்." if bal else " அழை அல்லது வாட்ஸ்அப் தொடுங்கள்."))
    r.speak = r.say.replace(spaced_phone(c["phone"]), say_digits(c["phone"]))
    customer_actions(q, r, c, bal)


def price_label(p, src):
    price, mn, mx = price_source(p, src)
    unit = "/" + BASIS.get(p["pricing_basis"], p["unit"])
    if p["price_mode"] == "range":
        if mn is not None and mx is not None:
            return f"{inr(mn)} – {inr(mx)}{unit}"
        return None
    return f"{inr(price)}{unit}" if price is not None else None


def product_price_summary(p):
    """One line for a product: its price, or the range over its types."""
    if not p["variants"]:
        return price_label(p, None)
    labels = [price_label(p, v) for v in p["variants"]]
    priced = [(v, lab) for v, lab in zip(p["variants"], labels) if lab]
    if not priced:
        return None
    if len(priced) == 1:
        return f"{priced[0][0]['name']}: {priced[0][1]}"
    return f"{priced[0][0]['name']} {priced[0][1]} … {priced[-1][0]['name']} {priced[-1][1]}"


def a_price(conn, q, r):
    if not q.products:
        r.say = q.t("Which product? For example: price of 18 mm commercial plywood.", "எந்த பொருள்? உதாரணம்: 18 mm கமர்ஷியல் பிளைவுட் விலை.")
        r.suggest(q.t("Products without a price", "விலை இல்லாத பொருட்கள்"))
        return
    if len(q.products) > 1:
        names = ", ".join(p["name"] for p in q.products[:4])
        r.say = q.t(f"I found {len(q.products)} products: {names}. Here are their prices — tap one for its full rate card.",
                    f"{len(q.products)} பொருட்கள் உள்ளன: {names}. அவற்றின் விலை கீழே — முழு விவரத்திற்கு ஒன்றைத் தொடுங்கள்.")
        r.listing(q.t("Prices", "விலைகள்"), [{"title": p["name"], "sub": p["category"], "value": product_price_summary(p) or q.t("not set", "இல்லை"),
                                              "tone": "" if product_price_summary(p) else "muted", "ask": q.text, "pick": {"product_id": p["id"]}} for p in q.products])
        return
    p, v = q.products[0], q.variant
    gst = num(p["gst_rate"])
    if v or not p["variants"]:
        lab = price_label(p, v)
        name = p["name"] + (f" ({v['name']})" if v else "")
        r.say = (q.t(f"{name}: {lab}, plus {gst}% GST.", f"{name}: {lab}, கூடுதலாக {gst}% ஜிஎஸ்டி.") if lab
                 else q.t(f"{name} has no price in the Price List yet.", f"{name} க்கு இன்னும் விலை நிர்ணயிக்கப்படவில்லை."))
    else:
        items = [(x["name"], price_label(p, x)) for x in p["variants"]]
        priced = [x for x in items if x[1]]
        r.say = (q.t(f"{p['name']}: " + "; ".join(f"{n} {lab}" for n, lab in priced[:4]) + (" and more" if len(priced) > 4 else "") + f". GST {gst}%.",
                     f"{p['name']} விலை: " + "; ".join(f"{n} {lab}" for n, lab in priced[:4]) + f". ஜிஎஸ்டி {gst}%.") if priced
                 else q.t(f"{p['name']} has no prices in the Price List yet.", f"{p['name']} க்கு இன்னும் விலை நிர்ணயிக்கப்படவில்லை."))
        r.listing(q.t(f"{p['name']} — rate for each type", f"{p['name']} — ஒவ்வொரு வகையின் விலை"),
                  [{"title": n, "value": lab or q.t("not set", "இல்லை"), "tone": "" if lab else "muted"} for n, lab in items])
    r.action(q.t("New estimate", "புதிய மதிப்பீடு"), href="#/estimates/new", icon="plus")
    if g.user["role"] == "admin":
        r.action(q.t("Open price list", "விலை பட்டியல்"), href="#/admin/prices", icon="rupee")
    r.suggest(q.t(f"Sales of {p['name']} this month", f"இந்த மாதம் {p['name']} விற்பனை"))


def a_unpriced(conn, q, r):
    ps = unpriced_products(conn)
    if not ps:
        r.say = q.t("Every product has a price.", "எல்லா பொருட்களுக்கும் விலை உள்ளது.")
        return
    r.say = q.t(f"{plural(len(ps), 'product')} {'has' if len(ps) == 1 else 'have'} no price yet, so they cannot be quoted. For example: {', '.join(p['name'] for p in ps[:3])}.",
                f"{len(ps)} பொருட்களுக்கு இன்னும் விலை இல்லை; அவற்றை மதிப்பீடு செய்ய முடியாது. உதாரணம்: {', '.join(p['name'] for p in ps[:3])}.")
    r.listing(q.t("Products without a price", "விலை இல்லாத பொருட்கள்"), [{"title": p["name"], "sub": p["category"]} for p in ps[:15]])
    if g.user["role"] == "admin":
        r.action(q.t("Set prices", "விலை நிர்ணயி"), href="#/admin/prices", icon="rupee")


def a_gst(conn, q, r):
    key, frm, to, en, ta = q.period
    s = sales_totals(conn, frm, to)
    r.say = q.t(f"GST {en}: {inr(s['tax'])} on sales of {inr(s['taxable'])} before tax.",
                f"{ta} ஜிஎஸ்டி: {inr(s['tax'])} (வரிக்கு முன் விற்பனை {inr(s['taxable'])}).")
    r.stats([("CGST", inr(s["cgst"]), ""), ("SGST", inr(s["sgst"]), ""), ("IGST", inr(s["igst"]), ""),
             (q.t("Total GST", "மொத்த ஜிஎஸ்டி"), inr(s["tax"]), "")])
    r.action(q.t("GST report", "ஜிஎஸ்டி அறிக்கை"), href="#/reports?r=gst", icon="chart")


def a_staff(conn, q, r):
    key, frm, to, en, ta = q.period
    if not has_perm("perm_view_reports"):
        mine = sales_totals(conn, frm, to)
        r.say = q.t(f"Your sales {en}: {inr(mine['total'])} in {plural(mine['bills'], 'bill')}. Only the admin can see other staff.",
                    f"{ta} உங்கள் விற்பனை: {inr(mine['total'])} ({mine['bills']} பில்கள்). மற்ற பணியாளர் விவரம் நிர்வாகிக்கு மட்டும்.")
        return
    staff = rows(conn, """SELECT u.id, u.full_name AS name,
        (SELECT COUNT(*) FROM estimates e WHERE e.created_by = u.id AND e.is_deleted = 0 AND e.estimate_date BETWEEN ? AND ?) AS estimates,
        (SELECT COUNT(*) FROM invoices i WHERE i.created_by = u.id AND i.status <> 'cancelled' AND i.invoice_date BETWEEN ? AND ?) AS bills,
        (SELECT COALESCE(SUM(grand_total),0) FROM invoices i WHERE i.created_by = u.id AND i.status <> 'cancelled' AND i.invoice_date BETWEEN ? AND ?) AS sales
        FROM users u WHERE u.is_active = 1 ORDER BY sales DESC, estimates DESC""", [frm, to] * 3)
    if not any(x["sales"] or x["estimates"] for x in staff):
        r.say = q.t(f"No staff activity {en} yet.", f"{ta} இன்னும் பணியாளர் செயல்பாடு இல்லை.")
        return
    top = staff[0]
    r.say = q.t(f"Top {en}: {top['name']} with {inr(top['sales'])} in {plural(top['bills'], 'bill')} and {plural(top['estimates'], 'estimate')}.",
                f"{ta} முதலிடம்: {top['name']} — {inr(top['sales'])}, {top['bills']} பில்கள், {top['estimates']} மதிப்பீடுகள்.")
    r.listing(q.t(f"Staff {en}", f"{ta} பணியாளர்கள்"),
              [{"title": x["name"], "sub": q.t(f"{plural(x['bills'], 'bill')} · {plural(x['estimates'], 'estimate')}", f"{x['bills']} பில்கள் · {x['estimates']} மதிப்பீடுகள்"),
                "value": inr(x["sales"])} for x in staff[:10]])


def a_customers_count(conn, q, r):
    key, frm, to, en, ta = q.period
    where, params = scope_sql("c")
    total = scalar(conn, f"SELECT COUNT(*) FROM customers c WHERE c.is_deleted = 0 AND {where}", params)
    new = scalar(conn, f"""SELECT COUNT(*) FROM customers c WHERE c.is_deleted = 0 AND {where}
                          AND substr(c.created_at,1,10) BETWEEN ? AND ?""", params + [frm, to])
    r.say = q.t(f"{plural(new, 'new customer')} {en}. {plural(total, 'customer')} in all.",
                f"{ta} {new} புதிய வாடிக்கையாளர்கள். மொத்தம் {total} வாடிக்கையாளர்கள்.")
    r.stats([(q.t("New", "புதியவர்"), str(new), en if q.lang == "en" else ta), (q.t("All customers", "மொத்தம்"), str(total), "")])


def a_analysis(conn, q, r):
    """Looks at the business by itself: how sales move, money to collect, quotes to chase, gaps — and what to do."""
    key, frm, to, en, ta = q.period
    if key == "today":
        return a_today(conn, q, r)
    s = sales_totals(conn, frm, to)
    prev = None
    if key != "all":
        pf, pt = previous_range(frm, to, key)
        prev = sales_totals(conn, pf, pt)["total"]
    pl_en, pl_ta = prev_label(key)
    collected = sum(x["total"] for x in payments_by_method(conn, frm, to))
    dues, owing = dues_summary(conn)
    est = estimate_stats(conn, frm, to)
    tp = top_products(conn, frm, to, 1)
    tips = []
    if prev and s["total"] < prev * 0.85:
        tips.append(q.t(f"Sales are {_round((prev - s['total']) * 100 / prev)}% below {pl_en}. Call customers with open estimates to win them back.",
                        f"விற்பனை {pl_ta} விட {_round((prev - s['total']) * 100 / prev)}% குறைவு. திறந்த மதிப்பீடுகள் உள்ள வாடிக்கையாளர்களை அழைக்கவும்."))
    elif prev and s["total"] > prev * 1.15:
        tips.append(q.t(f"Good going: sales are {_round((s['total'] - prev) * 100 / prev)}% above {pl_en}.",
                        f"நல்ல முன்னேற்றம்: விற்பனை {pl_ta} விட {_round((s['total'] - prev) * 100 / prev)}% அதிகம்."))
    t = _d(to)
    if key == "this_month" and s["total"] and 3 <= t.day < monthrange(t.year, t.month)[1]:
        proj = s["total"] / t.day * monthrange(t.year, t.month)[1]
        tips.append(q.t(f"At this pace the month should end near {inr(proj)}.", f"இதே வேகத்தில் இந்த மாதம் சுமார் {inr(proj)} ஆகும்."))
    if dues["overdue"]:
        who = f" — {owing[0]['name']} owes the most" if owing else ""
        who_ta = f" — அதிகம் {owing[0]['name']}" if owing else ""
        tips.append(q.t(f"{inr(dues['overdue'])} is overdue on {plural(dues['overdue_n'], 'bill')}{who}. Send reminders today.",
                        f"{dues['overdue_n']} பில்களில் {inr(dues['overdue'])} காலதாமதம்{who_ta}. இன்றே நினைவூட்டல் அனுப்பவும்."))
    if est["expiring"]:
        tips.append(q.t(f"{plural(len(est['expiring']), 'estimate')} expire within 3 days — follow up before they lapse.",
                        f"{len(est['expiring'])} மதிப்பீடுகள் 3 நாட்களில் காலாவதியாகும் — முன்பே தொடர்பு கொள்ளவும்."))
    if est["n"] >= 5 and est["rate"] < 30:
        tips.append(q.t(f"Only {est['rate']}% of estimates became bills. A quick call after each quote usually helps.",
                        f"{est['rate']}% மதிப்பீடுகள் மட்டுமே பில் ஆனது. ஒவ்வொரு மதிப்பீட்டுக்கும் பிறகு அழைப்பது உதவும்."))
    if s["total"] and collected < s["total"] * 0.6:
        tips.append(q.t(f"Only {inr(collected)} was received against {inr(s['total'])} billed — keep an eye on credit.",
                        f"{inr(s['total'])} பில்லுக்கு {inr(collected)} மட்டுமே வசூல் — கடனைக் கவனிக்கவும்."))
    gone = inactive_customers(conn)
    if gone:
        tips.append(q.t(f"{plural(len(gone), 'regular customer')} {'has' if len(gone) == 1 else 'have'} not bought for 3 months (e.g. {', '.join(x['name'] for x in gone[:2])}) — a call may bring them back.",
                        f"{len(gone)} வழக்கமான வாடிக்கையாளர்கள் 3 மாதமாக வாங்கவில்லை (உ.தா. {', '.join(x['name'] for x in gone[:2])}) — அழைத்துப் பேசலாம்."))
    if g.user["role"] == "admin":
        up = unpriced_products(conn)
        if up:
            tips.append(q.t(f"{plural(len(up), 'product')} {'has' if len(up) == 1 else 'have'} no price — set them so staff can quote.",
                            f"{len(up)} பொருட்களுக்கு விலை இல்லை — மதிப்பீடு செய்ய விலை நிர்ணயிக்கவும்."))
    if not tips:
        tips.append(q.t("Everything looks steady. Keep following up open estimates.", "எல்லாம் சீராக உள்ளது. திறந்த மதிப்பீடுகளைத் தொடர்ந்து கவனிக்கவும்."))
    r.say = q.t(f"Here is my analysis {en}: sales {inr(s['total'])} from {plural(s['bills'], 'bill')}, {inr(collected)} received, {inr(dues['total'])} still to collect.",
                f"{ta} எனது பகுப்பாய்வு: விற்பனை {inr(s['total'])} ({s['bills']} பில்கள்), வசூல் {inr(collected)}, வசூலிக்க வேண்டியது {inr(dues['total'])}.")
    if tp:
        r.say += " " + q.t(f"Best seller: {tp[0]['name']}.", f"அதிகம் விற்றது: {tp[0]['name']}.")
    r.say += " " + tips[0]
    r.stats([(q.t("Sales", "விற்பனை"), inr(s["total"]), change_text(q, s["total"], prev, pl_en, pl_ta) if prev else ""),
             (q.t("Received", "வசூல்"), inr(collected), ""),
             (q.t("To collect", "வசூலிக்க வேண்டியது"), inr(dues["total"]), q.t(f"{inr(dues['overdue'])} overdue", f"{inr(dues['overdue'])} தாமதம்"), "danger" if dues["overdue"] else ""),
             (q.t("Estimates → bills", "மதிப்பீடு → பில்"), f"{est['rate']}%", q.t(plural(est["n"], "estimate"), f"{est['n']} மதிப்பீடுகள்"))])
    r.tips(q.t("What I suggest", "எனது ஆலோசனைகள்"), tips)
    if gone:
        r.listing(q.t("Not bought for 3 months", "3 மாதமாக வாங்காதவர்கள்"),
                  [{"title": x["name"], "sub": q.t(f"last bill {fd(q, x['last'])} · {plural(x['bills'], 'bill')}", f"கடைசி பில் {fd(q, x['last'])} · {x['bills']} பில்கள்"),
                    "value": inr(x["total"]), "href": f"#/customers/{x['id']}"} for x in gone])
    r.suggest(q.t("Who owes money?", "யார் பாக்கி வைத்திருக்கிறார்கள்?"), q.t(f"Top products {en}", f"{ta} அதிகம் விற்ற பொருட்கள்"),
              q.t("Estimates expiring", "காலாவதியாகும் மதிப்பீடுகள்"))


def today_facts(conn):
    """What matters today, for the briefing and the Home highlights."""
    t = today_str()
    y = _s(_d(t) - timedelta(days=1))
    f = {"sales": sales_totals(conn, t, t), "sales_y": sales_totals(conn, y, y)["total"],
         "received": sum(x["total"] for x in payments_by_method(conn, t, t))}
    ec, ep = _est()
    f["estimates"] = scalar(conn, f"SELECT COUNT(*) FROM estimates e WHERE {W(ec)} AND e.estimate_date = ?", ep + [t]) or 0
    where, params = scope_sql("c")
    f["new_customers"] = scalar(conn, f"""SELECT COUNT(*) FROM customers c WHERE c.is_deleted = 0 AND {where}
                                         AND substr(c.created_at,1,10) = ?""", params + [t]) or 0
    f["dues"], f["owing"] = dues_summary(conn)
    f["expiring"] = estimate_stats(conn, t, t)["expiring"]
    f["fresh_quotes"] = rows(conn, f"""SELECT e.id, e.number, e.bill_name, e.grand_total, e.estimate_date FROM estimates e
        WHERE {W(ec)} AND e.status = 'open' AND e.estimate_date BETWEEN ? AND ? ORDER BY e.grand_total DESC LIMIT 3""",
                               ep + [_ago(2), y])
    wk = top_products(conn, _ago(6), t, 1)
    f["best_week"] = wk[0] if wk else None
    f["unpriced"] = unpriced_products(conn) if g.user["role"] == "admin" else []
    return f


def greeting(q):
    h = now().hour
    name = (g.user.get("full_name") or "").split(" ")[0]
    en = "Good morning" if h < 12 else "Good afternoon" if h < 17 else "Good evening"
    ta = "காலை வணக்கம்" if h < 12 else "மதிய வணக்கம்" if h < 17 else "மாலை வணக்கம்"
    return q.t(f"{en}, {name}.", f"{ta} {name}.")


def a_today(conn, q, r):
    f = today_facts(conn)
    s, dues, owing = f["sales"], f["dues"], f["owing"]
    parts = [greeting(q)]
    if s["bills"]:
        parts.append(q.t(f"Today so far: sales {inr(s['total'])} from {plural(s['bills'], 'bill')}, {inr(f['received'])} received.",
                         f"இன்று இதுவரை: விற்பனை {inr(s['total'])} ({s['bills']} பில்கள்), வசூல் {inr(f['received'])}."))
    else:
        parts.append(q.t(f"No bills yet today; {inr(f['received'])} received so far.", f"இன்று இன்னும் பில் இல்லை; வசூல் {inr(f['received'])}."))
    if f["estimates"]:
        parts.append(q.t(f"{plural(f['estimates'], 'estimate')} made today.", f"இன்று {f['estimates']} மதிப்பீடுகள்."))
    todo = []
    if dues["overdue"]:
        top = owing[0] if owing and owing[0]["overdue"] else None
        parts.append(q.t(f"To follow up: {inr(dues['overdue'])} is overdue on {plural(dues['overdue_n'], 'bill')}" + (f", most with {top['name']}." if top else "."),
                         f"கவனிக்க: {dues['overdue_n']} பில்களில் {inr(dues['overdue'])} காலதாமதம்" + (f", அதிகம் {top['name']}." if top else ".")))
        for x in [o for o in owing if o["overdue"]][:3]:
            todo.append({"title": q.t(f"Collect from {x['name']}", f"{x['name']} இடம் வசூல்"),
                         "sub": q.t(f"{inr(x['overdue'])} overdue · {(_d(today_str()) - _d(x['oldest_due'])).days} days", f"{inr(x['overdue'])} தாமதம் · {(_d(today_str()) - _d(x['oldest_due'])).days} நாள்"),
                         "value": inr(x["balance"]), "href": f"#/customers/{x['id']}", "tone": "danger",
                         "wa": {"phone": x["whatsapp"] or x["phone"], "text": reminder_text(q, x["name"], x["balance"])} if (x["whatsapp"] or x["phone"]) else None})
    if f["expiring"]:
        parts.append(q.t(f"{plural(len(f['expiring']), 'estimate')} expire within 3 days.", f"{len(f['expiring'])} மதிப்பீடுகள் 3 நாட்களில் காலாவதி."))
        for x in f["expiring"][:3]:
            todo.append({"title": q.t(f"Call {x['bill_name']} about {x['number']}", f"{x['bill_name']} — {x['number']} பற்றி அழைக்கவும்"),
                         "sub": q.t("valid till ", "செல்லுபடி ") + fd(q, x["valid_until"]), "value": inr(x["grand_total"]),
                         "href": f"#/estimates/{x['id']}", "tone": "warn"})
    for x in f["fresh_quotes"][:2]:
        todo.append({"title": q.t(f"Follow up {x['bill_name']}'s quote", f"{x['bill_name']} மதிப்பீட்டைப் பின்தொடரவும்"),
                     "sub": f"{x['number']} · {fd(q, x['estimate_date'])}", "value": inr(x["grand_total"]), "href": f"#/estimates/{x['id']}"})
    if f["unpriced"]:
        todo.append({"title": q.t(f"Set prices for {plural(len(f['unpriced']), 'product')}", f"{len(f['unpriced'])} பொருட்களுக்கு விலை நிர்ணயிக்கவும்"),
                     "sub": ", ".join(p["name"] for p in f["unpriced"][:3]), "href": "#/admin/prices", "tone": "warn"})
    if not todo:
        parts.append(q.t("No overdue bills or expiring quotes — all clear.", "தாமத பில்களோ காலாவதி மதிப்பீடுகளோ இல்லை — எல்லாம் சரி."))
    r.say = " ".join(parts)
    r.stats([(q.t("Sales today", "இன்று விற்பனை"), inr(s["total"]), q.t(f"yesterday {inr(f['sales_y'])}", f"நேற்று {inr(f['sales_y'])}")),
             (q.t("Received today", "இன்று வசூல்"), inr(f["received"]), ""),
             (q.t("Estimates today", "இன்று மதிப்பீடுகள்"), str(f["estimates"]), ""),
             (q.t("To collect", "வசூலிக்க வேண்டியது"), inr(dues["total"]), q.t(f"{inr(dues['overdue'])} overdue", f"{inr(dues['overdue'])} தாமதம்"), "danger" if dues["overdue"] else "")])
    if todo:
        r.listing(q.t("To do today", "இன்று செய்ய வேண்டியவை"), todo)
    if f["best_week"]:
        r.tips(q.t("Good to know", "தெரிந்துகொள்ள"), [q.t(f"Best seller this week: {f['best_week']['name']} ({inr(f['best_week']['total'])}).",
                                                          f"இந்த வாரம் அதிகம் விற்றது: {f['best_week']['name']} ({inr(f['best_week']['total'])})."),
                                                    q.t(f"{plural(f['new_customers'], 'new customer')} today.", f"இன்று {f['new_customers']} புதிய வாடிக்கையாளர்கள்.")])
    r.suggest(q.t("Who owes money?", "யார் பாக்கி வைத்திருக்கிறார்கள்?"), q.t("How is my business this month?", "இந்த மாதம் வியாபாரம் எப்படி?"),
              q.t("Top products this week", "இந்த வாரம் அதிகம் விற்ற பொருட்கள்"), q.t("How do I make a bill?", "பில் எப்படி போடுவது?"))


def doc_pdf(kind, d, phone):
    """What the app needs to send this estimate / invoice PDF on WhatsApp (read only: nothing is saved)."""
    return {"kind": kind, "id": d["id"], "number": d["number"], "name": d["bill_name"], "phone": phone or "",
            "date": d.get("invoice_date") if kind == "invoice" else d.get("estimate_date"),
            "valid_until": d.get("valid_until"), "total": d["grand_total"],
            "paid": d.get("amount_paid"), "balance": d.get("balance")}


def a_doc(conn, q, r):
    kind, d = q.doc
    items = rows(conn, """SELECT name, variant_name, qty, unit, measure, pricing_basis, total FROM doc_items
                         WHERE doc_type = ? AND doc_id = ? ORDER BY line_no""", (kind, d["id"]))
    phone = d.get("c_whatsapp") or d.get("c_phone") or d.get("bill_phone")
    lines = [{"title": x["name"] + (f" ({x['variant_name']})" if x["variant_name"] else ""),
              "sub": qty_text(x["qty"], x["unit"], x["measure"], x["pricing_basis"]), "value": inr(x["total"])} for x in items[:8]]
    if kind == "invoice":
        st_en, st_ta = INV_STATUS[d["status"]]
        href = f"#/invoices/{d['id']}"
        late = d["status"] in ("unpaid", "partial") and d["due_date"] and d["due_date"] < today_str()
        r.say = q.t(f"Bill {d['number']} for {d['bill_name']}, {fd(q, d['invoice_date'])}: total {inr(d['grand_total'])}, paid {inr(d['amount_paid'])}, balance {inr(d['balance'])} — {st_en}.",
                    f"பில் {d['number']} — {d['bill_name']}, {fd(q, d['invoice_date'])}: மொத்தம் {inr(d['grand_total'])}, செலுத்தியது {inr(d['amount_paid'])}, பாக்கி {inr(d['balance'])} — {st_ta}.")
        if late:
            r.say += " " + q.t(f"The payment was due on {fd(q, d['due_date'])}.", f"கெடு தேதி {fd(q, d['due_date'])} முடிந்துவிட்டது.")
        r.stats([(q.t("Total", "மொத்தம்"), inr(d["grand_total"]), ""), (q.t("Paid", "செலுத்தியது"), inr(d["amount_paid"]), ""),
                 (q.t("Balance", "பாக்கி"), inr(d["balance"]), "", "danger" if d["balance"] and late else ""),
                 (q.t("Status", "நிலை"), q.t(st_en, st_ta), "")])
        if lines:
            r.listing(q.t("Items", "பொருட்கள்"), lines)
        r.action(q.t("Open bill", "பில் திற"), href=href, icon="receipt")
        r.action(q.t("Customer", "வாடிக்கையாளர்"), href=f"#/customers/{d['customer_id']}", icon="user")
        if d["status"] != "cancelled":
            r.action(q.t("Send PDF on WhatsApp", "PDF வாட்ஸ்அப்பில் அனுப்பு"), icon="chat", pdf=doc_pdf("invoice", d, phone))
        if d["balance"] and d["status"] in ("unpaid", "partial") and phone:
            r.action(q.t("WhatsApp reminder", "வாட்ஸ்அப் நினைவூட்டல்"), icon="chat", wa={"phone": phone, "text": reminder_text(q, d["bill_name"], d["balance"])})
    else:
        st_en, st_ta = EST_STATUS[d["status"]]
        expired = d["status"] == "open" and d["valid_until"] and d["valid_until"] < today_str()
        href = f"#/estimates/{d['id']}"
        r.say = q.t(f"Estimate {d['number']} for {d['bill_name']}, {fd(q, d['estimate_date'])}: {inr(d['grand_total'])} — {'expired on ' + fd(q, d['valid_until']) if expired else st_en}.",
                    f"மதிப்பீடு {d['number']} — {d['bill_name']}, {fd(q, d['estimate_date'])}: {inr(d['grand_total'])} — {fd(q, d['valid_until']) + ' அன்று காலாவதியானது' if expired else st_ta}.")
        if d["status"] == "open" and not expired and d["valid_until"]:
            r.say += " " + q.t(f"Valid till {fd(q, d['valid_until'])}.", f"{fd(q, d['valid_until'])} வரை செல்லுபடி.")
        r.stats([(q.t("Total", "மொத்தம்"), inr(d["grand_total"]), ""), (q.t("Status", "நிலை"), q.t("expired", "காலாவதி") if expired else q.t(st_en, st_ta), "", "warn" if expired else ""),
                 (q.t("Valid till", "செல்லுபடி"), fd(q, d["valid_until"]) or "—", "")])
        if lines:
            r.listing(q.t("Items", "பொருட்கள்"), lines)
        r.action(q.t("Open estimate", "மதிப்பீடு திற"), href=href, icon="file")
        if d.get("invoice_id"):
            r.action(q.t("Open its bill", "அதன் பில்"), href=f"#/invoices/{d['invoice_id']}", icon="receipt")
        r.action(q.t("Customer", "வாடிக்கையாளர்"), href=f"#/customers/{d['customer_id']}", icon="user")
        if d["status"] != "cancelled":
            r.action(q.t("Send PDF on WhatsApp", "PDF வாட்ஸ்அப்பில் அனுப்பு"), icon="chat", pdf=doc_pdf("estimate", d, phone))
    if q.nav_verb:
        r.navigate = href


# ---------------------------------------------------------------------------------- guidance
GUIDES = [  # checked in this order when two topics match equally
    {"key": "voice", "en": ["voice", "speak", "speaking", "talk", "mic", "microphone", "dictate"], "ta": ["குரல்", "பேச", "மைக்"],
     "title": ("How to fill an estimate by voice", "குரல் மூலம் மதிப்பீடு"), "href": "#/estimates/new", "open": ("Open New Estimate", "புதிய மதிப்பீடு திற"),
     "steps": [("Open New Estimate (the + button) and tap “Fill by voice”.", "புதிய மதிப்பீடு (+ பொத்தான்) திறந்து “Fill by voice” தொடுங்கள்."),
               ("Choose English or தமிழ். One question is asked at a time while the mic listens.", "English அல்லது தமிழ் தேர்வு செய்யுங்கள். ஒவ்வொரு கேள்வியாகக் கேட்டு மைக் கேட்கும்."),
               ("Say the customer's name, mobile number, address and city.", "வாடிக்கையாளர் பெயர், மொபைல் எண், முகவரி, ஊர் சொல்லுங்கள்."),
               ("Say the products, then the size and colour of each — or just tap the pictures.", "பொருட்கள், ஒவ்வொன்றின் அளவு, நிறம் சொல்லுங்கள் — அல்லது படங்களைத் தொடுங்கள்."),
               ("Say the type and quantity, check the price on the last page and tap “Save customer & estimate”.", "வகை, எண்ணிக்கை சொல்லி, கடைசி பக்கத்தில் விலையைச் சரிபார்த்து “Save customer & estimate” தொடுங்கள்.")]},
    {"key": "share", "en": ["share", "whatsapp", "pdf", "send", "mail", "email", "print", "printout"], "ta": ["பகிர", "அனுப்ப", "வாட்ஸ்அப்", "பிடிஎஃப்", "பிரிண்ட்"],
     "title": ("How to share an estimate or bill", "மதிப்பீடு / பில் பகிர்வது எப்படி"), "href": "#/estimates", "open": ("Open Estimates", "மதிப்பீடுகள் திற"),
     "steps": [("Open the estimate or bill (Estimates or Bills in the menu).", "மதிப்பீடு அல்லது பில்லைத் திறக்கவும் (மெனுவில் Estimates / Bills)."),
               ("Use the buttons at the top: PDF, Print, Share, WhatsApp or Email.", "மேலே உள்ள பொத்தான்கள்: PDF, Print, Share, WhatsApp, Email."),
               ("WhatsApp opens with the customer's number and a ready message; Email also downloads the PDF to attach.", "WhatsApp வாடிக்கையாளர் எண்ணுடனும் செய்தியுடனும் திறக்கும்; Email-க்கு PDF பதிவிறக்கமாகும்."),
               ("Right after saving a new estimate, the same send buttons are shown.", "புதிய மதிப்பீட்டைச் சேமித்தவுடன் இதே அனுப்பும் பொத்தான்கள் காட்டப்படும்.")]},
    {"key": "payment", "en": ["payment", "payments", "receive", "collect", "money", "cash", "advance", "paid", "pay", "upi", "receipt"],
     "ta": ["பணம்", "வசூல்", "பேமெண்ட்", "கட்டண", "முன்பணம்"],
     "title": ("How to receive a payment", "பணம் பெறுவது எப்படி"), "href": "#/invoices?status=due", "open": ("Open bills to collect", "வசூலிக்க வேண்டிய பில்கள்"),
     "steps": [("Tap Receive Payment on Home, or open Bills → “To collect”.", "முகப்பில் Receive Payment தொடுங்கள், அல்லது Bills → “To collect” திறக்கவும்."),
               ("Open the customer's bill.", "வாடிக்கையாளரின் பில்லைத் திறக்கவும்."),
               ("Tap “Receive Payment”, enter the amount and choose Cash, UPI, Card or Bank.", "“Receive Payment” தொட்டு, தொகையை உள்ளிட்டு Cash, UPI, Card அல்லது Bank தேர்வு செய்யுங்கள்."),
               ("Save. A receipt number is given and the bill's balance goes down.", "சேமியுங்கள். ரசீது எண் வரும், பில்லின் பாக்கி குறையும்."),
               ("Advance before billing: open the estimate and tap “Receive advance”.", "பில்லுக்கு முன் முன்பணம்: மதிப்பீட்டைத் திறந்து “Receive advance” தொடுங்கள்.")]},
    {"key": "cancel", "en": ["cancel", "delete", "remove", "undo", "wrong"], "ta": ["ரத்து", "நீக்க", "கேன்சல்", "தவறு"],
     "title": ("How to cancel or correct", "ரத்து / திருத்தம் செய்வது எப்படி"), "href": "#/invoices", "open": ("Open Bills", "பில்கள் திற"),
     "steps": [("A bill: open it and tap “Cancel bill” (only if you are allowed), and give the reason.", "பில்: அதைத் திறந்து “Cancel bill” தொட்டு (அனுமதி இருந்தால்) காரணம் கொடுங்கள்."),
               ("A cancelled bill stays in the records, marked Cancelled, so the accounts stay correct.", "ரத்தான பில் பதிவில் “Cancelled” என இருக்கும்; கணக்கு சரியாக இருக்கும்."),
               ("An estimate: open it and tap Edit to change it before it becomes a bill.", "மதிப்பீடு: பில் ஆவதற்கு முன் திறந்து Edit தொட்டு மாற்றலாம்."),
               ("Deleted items go to Trash, where the admin can restore them.", "நீக்கியவை Trash-ல் இருக்கும்; நிர்வாகி மீட்டெடுக்கலாம்.")]},
    {"key": "price", "en": ["price", "prices", "rate", "rates", "pricing", "mrp", "cost"], "ta": ["விலை", "ரேட்"], "admin": True,
     "title": ("How to set or change prices", "விலை நிர்ணயிப்பது எப்படி"), "href": "#/admin/prices", "open": ("Open Price List", "விலை பட்டியல் திற"),
     "steps": [("Open the menu → Admin → Price List.", "மெனு → Admin → Price List திறக்கவும்."),
               ("Search the product.", "பொருளைத் தேடுங்கள்."),
               ("Type the rate for each type (or a min–max range).", "ஒவ்வொரு வகைக்கும் விலை (அல்லது குறைந்த–அதிக வரம்பு) உள்ளிடுங்கள்."),
               ("Tap “Save all”. New estimates use the new rates at once.", "“Save all” தொடுங்கள். புதிய மதிப்பீடுகளில் உடனே புதிய விலை வரும்.")],
     "staff_steps": [("Only the admin can change prices.", "விலையை நிர்வாகி மட்டுமே மாற்ற முடியும்."),
                     ("While making an estimate you see each product's rate on its picture and on the last page.", "மதிப்பீடு செய்யும்போது ஒவ்வொரு பொருளின் விலையும் படத்திலும் கடைசி பக்கத்திலும் தெரியும்."),
                     ("You can also ask me: “price of 18 mm commercial plywood”.", "என்னிடமும் கேட்கலாம்: “18 mm கமர்ஷியல் பிளைவுட் விலை”.")]},
    {"key": "estimate", "en": ["estimate", "estimates", "estimation", "quotation", "quote", "quotations"], "ta": ["மதிப்பீடு", "எஸ்டிமேட்", "கொட்டேஷன்"],
     "title": ("How to make an estimate", "மதிப்பீடு போடுவது எப்படி"), "href": "#/estimates/new", "open": ("Open New Estimate", "புதிய மதிப்பீடு திற"),
     "steps": [("Tap New Estimate (the + button at the bottom on a phone).", "New Estimate தொடுங்கள் (போனில் கீழே உள்ள + பொத்தான்)."),
               ("Page 1: type the customer's mobile number. A customer who came before is filled in by itself; for a new one, type the name.", "பக்கம் 1: வாடிக்கையாளர் மொபைல் எண். முன்பு வந்தவர் என்றால் தானாக நிரம்பும்; புதியவர் என்றால் பெயர் உள்ளிடுங்கள்."),
               ("Page 2: the address and city.", "பக்கம் 2: முகவரி, ஊர்."),
               ("Page 3: tick every product the customer wants, then choose the size and colour of each.", "பக்கம் 3: வேண்டிய பொருட்களை டிக் செய்து, ஒவ்வொன்றின் அளவு, நிறம் தேர்வு செய்யுங்கள்."),
               ("Page 4: check the type, quantity and rate — the total with GST is worked out for you.", "பக்கம் 4: வகை, எண்ணிக்கை, விலை சரிபார்க்கவும் — ஜிஎஸ்டி உடன் மொத்தம் தானாக வரும்."),
               ("Tap “Save customer & estimate”, then send it as PDF, WhatsApp or Email.", "“Save customer & estimate” தொட்டு, PDF, WhatsApp அல்லது Email ஆக அனுப்புங்கள்.")]},
    {"key": "bill", "en": ["bill", "bills", "invoice", "invoices", "billing", "convert"], "ta": ["பில்", "இன்வாய்ஸ்"],
     "title": ("How to make a bill", "பில் போடுவது எப்படி"), "href": "#/estimates", "open": ("Open Estimates", "மதிப்பீடுகள் திற"),
     "steps": [("Open Estimates and tap the customer's estimate.", "Estimates திறந்து வாடிக்கையாளரின் மதிப்பீட்டைத் தொடுங்கள்."),
               ("Tap “Make Invoice”.", "“Make Invoice” தொடுங்கள்."),
               ("Check the date, the due date and any payment received now.", "தேதி, கெடு தேதி, இப்போது பெற்ற பணம் சரிபார்க்கவும்."),
               ("Save. The bill gets its number by itself; share it as PDF or WhatsApp.", "சேமியுங்கள். பில் எண் தானாக வரும்; PDF அல்லது WhatsApp ஆக பகிரலாம்.")]},
    {"key": "product", "en": ["product", "products", "item", "items", "model", "models", "category"], "ta": ["பொருள்", "ப்ராடக்ட்"], "admin": True,
     "title": ("How to add a product", "புதிய பொருள் சேர்ப்பது எப்படி"), "href": "#/admin/products", "open": ("Open Products", "பொருட்கள் திற"),
     "steps": [("Open the menu → Admin → Products and tap “Add product”.", "மெனு → Admin → Products திறந்து “Add product” தொடுங்கள்."),
               ("Enter the name, category, unit, how it is priced (per piece, sq.ft, cu.ft or running ft) and GST.", "பெயர், வகை, அலகு, விலை முறை (ஒன்றுக்கு, சதுர அடி, கன அடி, நீள அடி), ஜிஎஸ்டி உள்ளிடுங்கள்."),
               ("Add its types (thickness / size) if it has any, and save.", "வகைகள் (தடிமன் / அளவு) இருந்தால் சேர்த்து சேமியுங்கள்."),
               ("Then set its rate in the Price List.", "பிறகு Price List-ல் விலை நிர்ணயிக்கவும்.")],
     "staff_steps": [("Only the admin can add products. Ask the admin to add it.", "பொருட்களை நிர்வாகி மட்டுமே சேர்க்க முடியும்.")]},
    {"key": "staff", "en": ["staff", "employee", "employees", "user", "users", "worker", "salesman", "permission", "permissions"], "ta": ["பணியாளர்", "ஊழியர்"], "admin": True,
     "title": ("How to add staff", "பணியாளர் சேர்ப்பது எப்படி"), "href": "#/admin/users", "open": ("Open Staff", "பணியாளர்கள் திற"),
     "steps": [("Open the menu → Admin → Staff (Users) and tap “Add staff”.", "மெனு → Admin → Users திறந்து “Add staff” தொடுங்கள்."),
               ("Enter the name, a username and a password.", "பெயர், பயனர் பெயர், கடவுச்சொல் உள்ளிடுங்கள்."),
               ("Choose what they may do: see all customers, give discounts, make bills, receive payments, see reports.", "அனுமதிகள்: எல்லா வாடிக்கையாளர்கள், தள்ளுபடி, பில், பணம் பெறுதல், அறிக்கைகள்."),
               ("Save. They log in with that username and password.", "சேமியுங்கள். அவர்கள் அந்த பயனர் பெயர், கடவுச்சொல்லுடன் உள்நுழையலாம்.")],
     "staff_steps": [("Only the admin can add staff or change permissions.", "பணியாளர் சேர்ப்பது நிர்வாகிக்கு மட்டும்.")]},
    {"key": "backup", "en": ["backup", "restore"], "ta": ["காப்பு", "பேக்கப்"], "admin": True,
     "title": ("How to take a backup", "காப்புப் பிரதி எடுப்பது எப்படி"), "href": "#/admin/backup", "open": ("Open Backup", "காப்பு திற"),
     "steps": [("Open the menu → Admin → Backup.", "மெனு → Admin → Backup திறக்கவும்."),
               ("Tap “Download backup” and keep the file safe (a pen drive or Google Drive).", "“Download backup” தொட்டு கோப்பைப் பாதுகாப்பாக வையுங்கள் (பென் டிரைவ் / Google Drive)."),
               ("The app also makes automatic backups on this computer.", "இந்த கணினியில் தானியங்கி காப்பும் எடுக்கப்படுகிறது.")],
     "staff_steps": [("Only the admin can take or restore backups.", "காப்பு நிர்வாகிக்கு மட்டும்.")]},
    {"key": "password", "en": ["password", "login", "pin"], "ta": ["கடவுச்சொல்", "பாஸ்வேர்ட்"],
     "title": ("How to change your password", "கடவுச்சொல் மாற்றுவது எப்படி"), "href": "#/profile", "open": ("Open Profile", "சுயவிவரம் திற"),
     "steps": [("Open the menu → Profile (under your name).", "மெனு → Profile (உங்கள் பெயருக்குக் கீழ்) திறக்கவும்."),
               ("Under “Change password”, type the old password and the new one.", "“Change password”-ல் பழைய, புதிய கடவுச்சொல் உள்ளிடுங்கள்."),
               ("Save. Use 8 or more letters and numbers.", "சேமியுங்கள். 8 அல்லது அதற்கு மேல் எழுத்தும் எண்ணும் பயன்படுத்துங்கள்.")]},
    {"key": "report", "en": ["report", "reports", "excel", "csv", "export", "statement"], "ta": ["அறிக்கை", "ரிப்போர்ட்"],
     "title": ("How to see reports", "அறிக்கைகள் பார்ப்பது எப்படி"), "href": "#/reports", "open": ("Open Reports", "அறிக்கைகள் திற"),
     "steps": [("Open Reports.", "Reports திறக்கவும்."),
               ("Pick a report at the top: sales, GST, payments, estimates and more.", "மேலே அறிக்கையைத் தேர்வு செய்யுங்கள்: விற்பனை, ஜிஎஸ்டி, வரவு, மதிப்பீடுகள்."),
               ("Choose the dates (and a product, if you like).", "தேதிகளை (விரும்பினால் பொருளையும்) தேர்வு செய்யுங்கள்."),
               ("Tap “Excel / CSV” to download, or “Print”.", "பதிவிறக்க “Excel / CSV”, அச்சிட “Print”."),
               ("Or just ask me, for example “sales last month” or “GST this month”.", "அல்லது என்னிடம் கேளுங்கள்: “போன மாதம் விற்பனை”, “இந்த மாதம் ஜிஎஸ்டி”.")]},
    {"key": "language", "en": ["tamil", "language", "english", "labels", "label"], "ta": ["தமிழ்", "மொழி"],
     "title": ("Tamil and English", "தமிழ் / ஆங்கிலம்"), "href": None,
     "steps": [("The 文A button at the top shows or hides the Tamil labels under the English words.", "மேலே உள்ள 文A பொத்தான் தமிழ் லேபிள்களைக் காட்டும் / மறைக்கும்."),
               ("In voice filling and in this assistant, tap English or தமிழ் to choose the language you speak.", "குரல் நிரப்புதலிலும் இந்த உதவியாளரிலும் English அல்லது தமிழ் தேர்வு செய்யுங்கள்.")]},
    {"key": "theme", "en": ["dark", "light", "theme", "night", "bright", "brightness"], "ta": ["இருட்டு", "டார்க்"],
     "title": ("Dark and light screen", "இருண்ட / வெளிச்சத் திரை"), "href": None,
     "steps": [("The sun / moon button at the top switches between a light and a dark screen.", "மேலே உள்ள சூரியன் / நிலா பொத்தான் திரையை வெளிச்சம் / இருள் என மாற்றும்."),
               ("Dark is easier on the eyes at night and saves phone battery.", "இரவில் இருண்ட திரை கண்ணுக்கு நல்லது, பேட்டரியும் மிச்சம்.")]},
    {"key": "ai", "en": ["ai", "assistant", "agent", "you", "yourself", "chatbot", "bot"], "ta": ["உதவியாளர்", "ஏஐ"],
     "title": ("How to use the AI assistant", "AI உதவியாளரைப் பயன்படுத்துவது எப்படி"), "href": None,
     "steps": [("Tap the ✨ AI button at the top of any page.", "எந்தப் பக்கத்திலும் மேலே உள்ள ✨ AI பொத்தானைத் தொடுங்கள்."),
               ("Tap the mic and ask in English or Tamil, or type your question.", "மைக் தொட்டு தமிழிலோ ஆங்கிலத்திலோ கேளுங்கள், அல்லது தட்டச்சு செய்யுங்கள்."),
               ("I answer aloud with figures and buttons: open a page, call, or send a WhatsApp reminder.", "எண்களுடனும் பொத்தான்களுடனும் குரலில் பதில் சொல்வேன்: பக்கம் திற, அழை, வாட்ஸ்அப் நினைவூட்டல்."),
               ("Ask things like “today's sales”, “who owes money”, “Ravi's balance”, “price of teak”, “open bill 12”, “how do I make a bill”.", "உதாரணம்: “இன்று விற்பனை”, “யார் பாக்கி”, “ரவி பாக்கி”, “தேக்கு விலை”, “பில் 12 திற”, “பில் எப்படி போடுவது”."),
               ("If I don't understand, tap what you meant once — I remember it for everyone in the shop.", "புரியவில்லை என்றால் நீங்கள் கேட்டதை ஒருமுறை தொடுங்கள் — கடையில் எல்லோருக்கும் நினைவில் வைப்பேன்.")]},
    {"key": "customer", "en": ["customer", "customers", "client", "clients", "party"], "ta": ["வாடிக்கையாளர்", "கஸ்டமர்"],
     "title": ("How to add a customer", "வாடிக்கையாளர் சேர்ப்பது எப்படி"), "href": "#/estimates/new", "open": ("Open New Estimate", "புதிய மதிப்பீடு திற"),
     "steps": [("New customers are added on the first page of New Estimate: type the mobile number and the name.", "புதிய மதிப்பீட்டின் முதல் பக்கத்தில் மொபைல் எண், பெயர் உள்ளிட்டால் வாடிக்கையாளர் சேர்க்கப்படுவார்."),
               ("A customer who came before is found by the mobile number, so there are no duplicates.", "முன்பு வந்தவர் மொபைல் எண்ணால் கண்டுபிடிக்கப்படுவார்; இரட்டிப்பு இருக்காது."),
               ("The admin can also open Customers to see, change or add customers.", "நிர்வாகி Customers பக்கத்திலும் பார்க்கலாம், மாற்றலாம், சேர்க்கலாம்.")]},
    {"key": "app", "en": ["app", "application", "software", "system", "everything", "start", "begin", "use", "work"], "ta": ["செயலி", "ஆப்"],
     "title": ("A quick tour of the app", "செயலியின் சுருக்கமான அறிமுகம்"), "href": "#/", "open": ("Open Home", "முகப்பு திற"),
     "steps": [("Home: today's work, the AI highlights and the business summary.", "முகப்பு: இன்றைய வேலை, AI குறிப்புகள், வியாபார சுருக்கம்."),
               ("New Estimate: customer and products → price → save and share.", "புதிய மதிப்பீடு: வாடிக்கையாளர், பொருட்கள் → விலை → சேமித்து பகிர்."),
               ("Estimates: every quote; open one to make its bill.", "மதிப்பீடுகள்: எல்லா மதிப்பீடுகளும்; திறந்து பில் போடலாம்."),
               ("Bills: every bill; “To collect” shows who still has to pay.", "பில்கள்: எல்லா பில்களும்; “To collect” பாக்கி உள்ளவர்களைக் காட்டும்."),
               ("Payments: every payment received, with receipts.", "பணம் வரவு: பெற்ற எல்லா பணமும், ரசீதுகளுடன்."),
               ("Reports: sales, GST, payments and more, as Excel or print.", "அறிக்கைகள்: விற்பனை, ஜிஎஸ்டி, வரவு — Excel அல்லது அச்சு."),
               ("✨ AI: ask me anything about the shop, by voice or typing.", "✨ AI: கடை பற்றி எதையும் குரலிலோ தட்டச்சிலோ கேளுங்கள்.")]},
]
GUIDE_BY_KEY = {x["key"]: x for x in GUIDES}


def find_topic(q):
    best, best_s = None, 0
    for gd in GUIDES:
        s = len(set().union(*([_word_hit(q, w) for w in gd["en"]] + [_word_hit(q, w, True) for w in gd["ta"]])))
        if s > best_s:
            best, best_s = gd, s
    return best


def a_guide(conn, q, r):
    gd = q.topic
    if not gd:
        r.say = q.t("I can guide you step by step. What would you like to do?", "படிப்படியாக வழிகாட்டுவேன். என்ன செய்ய வேண்டும்?")
        for k in ("estimate", "bill", "payment", "share", "voice", "report", "app"):
            r.suggest(q.t(*GUIDE_BY_KEY[k]["title"]))
        return
    staff_only = gd.get("admin") and g.user["role"] != "admin"
    steps = gd.get("staff_steps") if staff_only else gd["steps"]
    title = q.t(*gd["title"])
    items = [q.t(en, ta) for en, ta in steps]
    r.say = f"{title}: " + " ".join(f"{k + 1}. {s}" for k, s in enumerate(items)) if not staff_only else " ".join(items)
    r.steps(title, items)
    if gd.get("href") and not staff_only:
        r.action(q.t(*gd["open"]), href=gd["href"], icon="right")
    for k in ("estimate", "bill", "payment", "share"):
        if k != gd["key"]:
            r.suggest(q.t(*GUIDE_BY_KEY[k]["title"]))


PAGE_HELP = [  # (path pattern, (name en, name ta), what it is for — en, ta)
    (r"^/$", ("Home", "முகப்பு"), ["Home shows today's work: quick buttons, the AI highlights and the business summary with charts.",
                                   "Tap a tile to start, or change the dates to see another period."],
     ["முகப்பு இன்றைய வேலையைக் காட்டும்: விரைவு பொத்தான்கள், AI குறிப்புகள், வியாபார சுருக்கம்.", "ஒரு பொத்தானைத் தொட்டு தொடங்குங்கள், அல்லது தேதிகளை மாற்றிப் பாருங்கள்."]),
    (r"^/estimates/new$", ("New Estimate", "புதிய மதிப்பீடு"), ["Four pages: customer mobile and name → address → products (tick, size, colour) → quantity and price.",
                                                             "“Fill by voice” asks the same questions aloud. Save to keep the customer and the estimate."],
     ["நான்கு பக்கங்கள்: மொபைல், பெயர் → முகவரி → பொருட்கள் (டிக், அளவு, நிறம்) → எண்ணிக்கை, விலை.", "“Fill by voice” இதே கேள்விகளைக் குரலில் கேட்கும். சேமித்தால் வாடிக்கையாளரும் மதிப்பீடும் சேரும்."]),
    (r"^/estimates$", ("Estimates", "மதிப்பீடுகள்"), ["Every estimate, newest first. Search by number, name or phone, or filter by status.",
                                                    "Open one to share it, edit it or make its bill."],
     ["எல்லா மதிப்பீடுகளும், புதியவை முதலில். எண், பெயர், போன் கொண்டு தேடலாம்.", "ஒன்றைத் திறந்து பகிரலாம், திருத்தலாம், பில் போடலாம்."]),
    (r"^/estimates/\d+$", ("Estimate", "மதிப்பீடு"), ["This is one estimate. “Make Invoice” turns it into a bill; “Receive advance” records money before billing.",
                                                    "The PDF, Print, Share, WhatsApp and Email buttons send it to the customer. Ask me “explain this estimate”."],
     ["இது ஒரு மதிப்பீடு. “Make Invoice” பில் ஆக்கும்; “Receive advance” முன்பணம் பதிவு செய்யும்.", "PDF, Print, Share, WhatsApp, Email மூலம் அனுப்பலாம். “இந்த மதிப்பீடு விவரம்” என்று கேளுங்கள்."]),
    (r"^/estimates/\d+/(edit|copy)$", ("Edit estimate", "மதிப்பீடு திருத்தம்"), ["Change the customer, items, quantities or rates, then save. The total updates as you type."],
     ["வாடிக்கையாளர், பொருட்கள், எண்ணிக்கை, விலை மாற்றி சேமியுங்கள். மொத்தம் உடனே மாறும்."]),
    (r"^/invoices$", ("Bills", "பில்கள்"), ["Every bill. “To collect” and “Overdue” show who still has to pay.", "Open a bill to receive a payment or share it."],
     ["எல்லா பில்களும். “To collect”, “Overdue” பாக்கி உள்ளவர்களைக் காட்டும்.", "பில்லைத் திறந்து பணம் பெறலாம், பகிரலாம்."]),
    (r"^/invoices/\d+$", ("Bill", "பில்"), ["This is one bill. “Receive Payment” records money; the balance goes down by itself.",
                                           "Share it as PDF or WhatsApp. Ask me “explain this bill” for a quick summary."],
     ["இது ஒரு பில். “Receive Payment” பணத்தைப் பதிவு செய்யும்; பாக்கி தானாகக் குறையும்.", "PDF அல்லது WhatsApp ஆக பகிரலாம். “இந்த பில் விவரம்” என்று கேளுங்கள்."]),
    (r"^/payments$", ("Payments", "பணம் வரவு"), ["Every payment received, with the receipt number, method and bill.", "Search, or pick dates to see a period."],
     ["பெற்ற எல்லா பணமும் — ரசீது எண், முறை, பில்.", "தேடலாம், தேதிகள் தேர்வு செய்யலாம்."]),
    (r"^/reports$", ("Reports", "அறிக்கைகள்"), ["Pick a report at the top, choose the dates, then download Excel / CSV or print.", "Ask me for quick figures like “GST last month”."],
     ["மேலே அறிக்கையைத் தேர்வு செய்து, தேதிகள் கொடுத்து, Excel / CSV அல்லது அச்சு.", "“போன மாதம் ஜிஎஸ்டி” போல என்னிடம் கேட்கலாம்."]),
    (r"^/profile$", ("Profile", "சுயவிவரம்"), ["Your details and password. Change the password here."], ["உங்கள் விவரமும் கடவுச்சொல்லும். இங்கே கடவுச்சொல் மாற்றலாம்."]),
    (r"^/customers$", ("Customers", "வாடிக்கையாளர்கள்"), ["All customers. Search by name, phone or city; open one to see bills, balance and what they asked for."],
     ["எல்லா வாடிக்கையாளர்களும். பெயர், போன், ஊர் கொண்டு தேடலாம்; திறந்தால் பில்கள், பாக்கி, தேவை தெரியும்."]),
    (r"^/customers/\d+$", ("Customer", "வாடிக்கையாளர்"), ["One customer: contact details, products asked for, estimates, bills and balance.", "Ask me “his balance” or “his estimates”."],
     ["ஒரு வாடிக்கையாளர்: தொடர்பு, தேவை, மதிப்பீடுகள், பில்கள், பாக்கி.", "“இவர் பாக்கி”, “இவர் மதிப்பீடுகள்” என்று கேளுங்கள்."]),
    (r"^/customers/(new|\d+/edit)$", ("Customer form", "வாடிக்கையாளர் படிவம்"), ["Fill the customer's details page by page and save."], ["வாடிக்கையாளர் விவரங்களைப் பக்கம் பக்கமாக நிரப்பி சேமியுங்கள்."]),
    (r"^/admin/prices$", ("Price List", "விலை பட்டியல்"), ["Set the rate of every product and type here, then tap “Save all”."], ["ஒவ்வொரு பொருளுக்கும் வகைக்கும் விலை இங்கே; பிறகு “Save all”."]),
    (r"^/admin/products", ("Products", "பொருட்கள்"), ["Add or change products, their types, pictures, unit, GST and how they are priced."], ["பொருட்கள், வகைகள், அலகு, ஜிஎஸ்டி, விலை முறை சேர்க்கலாம் / மாற்றலாம்."]),
    (r"^/admin/categories$", ("Categories", "வகைகள்"), ["Groups of products (Timber, Plywood, Doors …) and their order."], ["பொருள் குழுக்கள் (மரம், பிளைவுட், கதவு …) மற்றும் வரிசை."]),
    (r"^/admin/users$", ("Staff", "பணியாளர்கள்"), ["Add staff, reset passwords and choose what each person may do."], ["பணியாளர் சேர்க்க, கடவுச்சொல் மாற்ற, அனுமதிகள் தேர்வு செய்ய."]),
    (r"^/admin/settings$", ("Settings", "அமைப்புகள்"), ["The shop's name, address, GSTIN, phones, logo, bill numbering, and the voice learning memory."], ["கடை பெயர், முகவரி, ஜிஎஸ்டிஐஎன், போன், லோகோ, பில் எண்கள், குரல் நினைவகம்."]),
    (r"^/admin/audit$", ("Activity log", "செயல்பாட்டு பதிவு"), ["Who did what and when: every save, change and delete."], ["யார் எப்போது என்ன செய்தார்கள் — எல்லா மாற்றங்களும்."]),
    (r"^/admin/trash$", ("Trash", "குப்பை"), ["Deleted customers and estimates; restore them from here."], ["நீக்கிய வாடிக்கையாளர்கள், மதிப்பீடுகள்; இங்கிருந்து மீட்கலாம்."]),
    (r"^/admin/backup$", ("Backup", "காப்பு"), ["Download a copy of all shop data and keep it safe."], ["எல்லா தரவின் நகலைப் பதிவிறக்கி பாதுகாப்பாக வையுங்கள்."]),
]


def a_page_help(conn, q, r, path="/"):
    for pat, (n_en, n_ta), en, ta in PAGE_HELP:
        if re.match(pat, path):
            r.say = q.t(f"This is the {n_en} page. ", f"இது {n_ta} பக்கம். ") + " ".join(q.t(a, b) for a, b in zip(en, ta))
            r.steps(q.t(n_en, n_ta), [q.t(a, b) for a, b in zip(en, ta)])
            break
    else:
        r.say = q.t("This page is part of the app. Ask me how to do something, for example “how do I make a bill?”.",
                    "இது செயலியின் ஒரு பக்கம். “பில் எப்படி போடுவது?” போல கேளுங்கள்.")
    r.suggest(q.t("What can you do?", "என்ன செய்ய முடியும்?"), q.t("A quick tour of the app", "செயலியின் சுருக்கமான அறிமுகம்"))


def a_help(conn, q, r):
    r.say = q.t("Ask me about the shop in English or Tamil: sales, money received, who owes money, top products, a customer, a price, "
                "estimates, GST or today's work. I can also open pages, find a bill by its number and guide you step by step.",
                "கடை பற்றி தமிழிலோ ஆங்கிலத்திலோ கேளுங்கள்: விற்பனை, வசூல், பாக்கி, அதிகம் விற்ற பொருட்கள், வாடிக்கையாளர், விலை, "
                "மதிப்பீடுகள், ஜிஎஸ்டி, இன்றைய வேலை. பக்கங்களைத் திறப்பேன், பில் எண் கொண்டு தேடுவேன், படிப்படியாக வழிகாட்டுவேன்.")
    r.tips(q.t("Try saying", "இப்படிக் கேளுங்கள்"), EXAMPLES[q.lang][:8])
    r.suggest(*EXAMPLES[q.lang][:5])


def a_greeting(conn, q, r):
    r.say = greeting(q) + " " + q.t("How can I help? Ask about today's work, sales, dues, customers or prices.",
                                    "எப்படி உதவலாம்? இன்றைய வேலை, விற்பனை, பாக்கி, வாடிக்கையாளர், விலை பற்றி கேளுங்கள்.")
    r.suggest(*EXAMPLES[q.lang][:4])


def a_thanks(conn, q, r):
    r.say = q.t("You're welcome! Anything else?", "மகிழ்ச்சி! வேறு ஏதாவது?")


EXAMPLES = {"en": ["What should I do today?", "Today's sales", "Who owes money?", "How is my business this month?",
                   "Top products this month", "Money received this week", "Estimates expiring", "How do I make a bill?",
                   "Open unpaid bills", "Products without a price"],
            "ta": ["இன்று என்ன செய்ய வேண்டும்?", "இன்று விற்பனை எவ்வளவு?", "யார் பாக்கி வைத்திருக்கிறார்கள்?",
                   "இந்த மாதம் வியாபாரம் எப்படி?", "இந்த மாதம் அதிகம் விற்ற பொருட்கள்", "இந்த வாரம் வசூல்",
                   "காலாவதியாகும் மதிப்பீடுகள்", "பில் எப்படி போடுவது?", "பாக்கி பில்கள் திற", "விலை இல்லாத பொருட்கள்"]}
CANONICAL = {"today": ("What should I do today?", "இன்று என்ன செய்ய வேண்டும்?"),
             "sales": ("Sales this month", "இந்த மாதம் விற்பனை"), "collections": ("Money received this month", "இந்த மாதம் வசூல்"),
             "dues": ("Who owes money?", "யார் பாக்கி வைத்திருக்கிறார்கள்?"),
             "top_products": ("Top products this month", "இந்த மாதம் அதிகம் விற்ற பொருட்கள்"),
             "top_customers": ("Top customers this month", "இந்த மாதம் முக்கிய வாடிக்கையாளர்கள்"),
             "estimates": ("Estimates this month", "இந்த மாதம் மதிப்பீடுகள்"), "gst": ("GST this month", "இந்த மாதம் ஜிஎஸ்டி"),
             "analysis": ("How is my business this month?", "இந்த மாதம் வியாபாரம் எப்படி?"),
             "unpriced": ("Products without a price", "விலை இல்லாத பொருட்கள்"),
             "staff": ("Staff performance this month", "இந்த மாதம் பணியாளர் செயல்பாடு"),
             "customers_count": ("New customers this month", "இந்த மாதம் புதிய வாடிக்கையாளர்கள்")}
HANDLERS = {"sales": a_sales, "collections": a_collections, "dues": a_dues, "top_products": a_top_products,
            "top_customers": a_top_customers, "estimates": a_estimates, "customer_info": a_customer_info,
            "contact": a_contact, "price": a_price, "unpriced": a_unpriced, "gst": a_gst, "staff": a_staff,
            "customers_count": a_customers_count, "analysis": a_analysis, "today": a_today, "help": a_help,
            "greeting": a_greeting, "thanks": a_thanks}


class Reply:
    def __init__(self, q):
        self.q = q
        self.say = ""
        self.speak = ""  # what is spoken when it differs from what is shown (phone digits one by one)
        self.cards, self.actions, self.suggestions = [], [], []
        self.navigate = None

    def stats(self, items):
        self.cards.append({"type": "stats", "items": [{"label": x[0], "value": x[1], "sub": x[2] if len(x) > 2 else "",
                                                        "tone": x[3] if len(x) > 3 else ""} for x in items]})

    def listing(self, title, rws):
        self.cards.append({"type": "list", "title": title, "rows": [{k: v for k, v in x.items() if v not in (None, "")} for x in rws]})

    def bars(self, title, data):
        self.cards.append({"type": "bars", "title": title, "data": data})

    def tips(self, title, items):
        self.cards.append({"type": "tips", "title": title, "items": items})

    def steps(self, title, items):
        self.cards.append({"type": "steps", "title": title, "items": items})

    def action(self, label, href=None, icon="right", wa=None, pdf=None):
        if len(self.actions) < 5:
            self.actions.append({k: v for k, v in {"label": label, "href": href, "icon": icon, "wa": wa, "pdf": pdf}.items() if v})

    def suggest(self, *items):
        for s in items:
            if s and s not in [x["ask"] for x in self.suggestions] and len(self.suggestions) < 5:
                self.suggestions.append({"label": s, "ask": s})

    def as_dict(self):
        self.say = re.sub(r"\s+", " ", self.say).strip()
        self.speak = re.sub(r"\s+", " ", self.speak).strip()
        return {"say": self.say, "speak": self.speak or self.say, "lang": self.q.lang, "cards": self.cards,
                "actions": self.actions, "suggestions": self.suggestions, "navigate": self.navigate}


# ============================================================================================ understanding
def learned_intent(conn, q):
    """A phrasing someone in the shop taught (the same words, or nearly)."""
    items = rows(conn, "SELECT heard, value FROM voice_memory WHERE kind = 'intent' ORDER BY uses DESC LIMIT 2000")
    if not items:
        return None
    key = voice_memory._norm(q.text)
    words = set(key.split())
    best, best_j = None, 0.0
    for it in items:
        if it["value"] not in INTENTS:
            continue
        if it["heard"] == key:
            return it["value"]
        hw = set(it["heard"].split())
        if hw and words:
            j = len(words & hw) / len(words | hw)
            if j > best_j:
                best, best_j = it["value"], j
    return best if best_j >= 0.75 else None


def understand(conn, text, lang, ctx=None, forced=None, pick=None):
    ctx = ctx if isinstance(ctx, dict) else {}
    pick = pick if isinstance(pick, dict) else {}
    q = Q(text, lang)
    q.mine = _emp() is not None
    score_intents(q)
    p = find_period(q)
    q.period_explicit = bool(p)
    q.nav_verb = find_nav_verb(q)
    nav = find_nav(q)
    q.doc = find_doc(conn, q)
    page_kind, page_id, page_path = parse_page(ctx.get("page"))
    q.page_path = page_path
    starts = q.norm.startswith(tuple(f + " " for f in FOLLOWUP_START)) or q.norm in FOLLOWUP_START
    q.follow = bool(ctx.get("intent")) and (starts or len(q.content()) <= 2)
    q.follow_marker = starts or any(t in ("it", "its", "that", "same", "அது", "அதன்", "அதே") for t in q.tokens)

    if forced in INTENTS:
        q.intent = forced
    elif q.doc:
        q.intent = "doc"
    else:
        learned = learned_intent(conn, q)
        if learned:
            q.intent = learned
        else:
            q.howto = detect_howto(q)
            if q.howto:
                q.topic = find_topic(q)
            data = {k for k in q.scores if k not in SMALL_TALK}
            if q.howto and (q.topic or not data):
                q.intent = "guide"
            elif page_help_asked(q) and not data - {"help"}:
                q.intent = "page_help"
            elif nav:
                outside = {k for k, toks in q.intent_tokens.items() if k not in SMALL_TALK and not toks <= nav["hits"]}
                strong_data = any(v >= 1 for k, v in q.scores.items() if k not in SMALL_TALK)
                if (q.nav_verb == "strong"
                        or (q.nav_verb == "weak" and not outside and not p)
                        or (not q.nav_verb and not strong_data and not p and len(q.content()) <= len(nav["hits"]) + 1)):
                    q.nav = nav
                    q.used |= nav["hits"]
            if not q.intent and not q.nav:
                q.intent = best_intent(q)
            if q.intent is None and not q.nav and p and p[0] == "today" and not q.follow and len(q.content()) <= 2:
                q.intent = "today"

    if q.intent in ("guide", "page_help", "doc") or q.nav:
        return _finish_period(q, p, ctx)

    # what the question is about
    if pick.get("customer_id"):
        q.customer = visible_customer(conn, pick["customer_id"])
    if pick.get("product_id"):
        pr, v = product_by_id(conn, pick["product_id"], pick.get("variant_id"))
        if pr:
            q.products, q.variant = [pr], v
    if not q.customer and not q.products:
        if q.intent in PRODUCT_INTENTS:
            q.products = find_products(conn, q)
        if not q.products and (q.intent in CUSTOMER_INTENTS or q.intent is None):
            cs = find_customers(conn, q)
            if len(cs) == 1:
                q.customer = cs[0]
            elif cs:
                q.customers = cs
        if q.intent is None and not q.customer and not q.customers:
            q.products = find_products(conn, q)
    # the page on screen: "this bill", "his balance" on a customer's page
    if page_kind and not q.customer and not q.customers and not q.products and refers_this(q):
        if page_kind == "customer" and (q.intent in CUSTOMER_INTENTS or q.intent is None):
            q.customer = visible_customer(conn, page_id)
            q.intent = q.intent or "customer_info"
        elif page_kind in ("invoice", "estimate") and q.intent in (None, "dues", "sales", "estimates", "customer_info", "collections"):
            d = load_doc(conn, page_kind, doc_id=page_id)
            if d:
                q.doc, q.intent = (page_kind, d), "doc"
                return _finish_period(q, p, ctx)
    # follow-up questions: "and last month?", "what about Ravi?", "his balance"
    if not q.intent and ctx.get("intent") in HANDLERS and q.follow and (p or q.customer or q.products or q.customers):
        q.intent = ctx["intent"]
        if q.customer and q.intent not in CUSTOMER_INTENTS:
            q.intent = "customer_info"
        if q.products and q.intent not in PRODUCT_INTENTS:
            q.intent = "price"
    if not q.intent and (q.customer or q.customers):
        q.intent = "customer_info"
    if not q.intent and q.products:
        q.intent = "price"
    if not q.intent and p:
        q.intent = "today" if p[0] == "today" else "analysis"
    if (not q.customer and not q.customers and q.intent in CUSTOMER_INTENTS and ctx.get("customer_id")
            and (any(t in PRONOUNS for t in q.tokens)
                 or ((q.follow_marker or not q.scores) and q.follow and ctx.get("intent") in CUSTOMER_INTENTS))):
        q.customer = visible_customer(conn, ctx["customer_id"])
    if (not q.products and q.intent in PRODUCT_INTENTS and ctx.get("product_ids") and q.follow_marker and not q.customer
            and ctx.get("intent") in PRODUCT_INTENTS):
        for pid in ctx["product_ids"][:8]:
            pr, v = product_by_id(conn, pid, ctx.get("variant_id"))
            if pr:
                q.products.append(pr)
                q.variant = q.variant or v
    return _finish_period(q, p, ctx)


def _finish_period(q, p, ctx):
    if p:
        key, extra = p
    elif ctx.get("period") and q.follow and ctx.get("intent") == q.intent and ctx["period"] in (
            set(PERIOD_LABELS) | {"days", "months", "month", "year", "date"}):
        key, extra = ctx["period"], ctx.get("period_extra")
    elif q.intent == "today":
        key, extra = "today", None
    elif q.customer and q.intent in ("sales", "collections", "estimates"):
        key, extra = "all", None
    else:
        key, extra = "this_month", None
    try:
        frm, to, en, ta = period_range(key, extra)
    except (ValueError, TypeError):
        key, extra = "this_month", None
        frm, to, en, ta = period_range(key)
    q.period, q.period_extra = (key, frm, to, en, ta), extra
    return q


def answer(conn, q):
    r = Reply(q)
    if q.nav:
        n_en, n_ta = q.nav["title"]
        if q.nav["admin"] and g.user["role"] != "admin":
            r.say = q.t(f"Only the admin can open {n_en}. You can ask me instead — for example a customer's name or a product's price.",
                        f"{n_ta} பக்கத்தை நிர்வாகி மட்டுமே திறக்க முடியும். என்னிடம் கேளுங்கள் — வாடிக்கையாளர் பெயர் அல்லது பொருள் விலை.")
            r.suggest(*EXAMPLES[q.lang][:3])
            return r
        r.say = q.t(f"Opening {n_en}.", f"{n_ta} திறக்கிறேன்.")
        r.navigate = "#" + q.nav["route"]
        return r
    if q.intent == "doc":
        a_doc(conn, q, r)
        return r
    if q.intent == "guide":
        a_guide(conn, q, r)
        return r
    if q.intent == "page_help":
        a_page_help(conn, q, r, q.page_path)
        return r
    if q.customers and (q.intent in CUSTOMER_INTENTS or q.intent is None):
        r.say = q.t(f"I found {len(q.customers)} customers with that name. Which one?", f"அந்தப் பெயரில் {len(q.customers)} வாடிக்கையாளர்கள் உள்ளனர். எவர்?")
        r.listing(q.t("Which customer?", "எந்த வாடிக்கையாளர்?"),
                  [{"title": c["name"], "sub": f"{c['code']} · {spaced_phone(c['phone'])}" + (f" · {c['city']}" if c.get("city") else ""),
                    "ask": q.text, "pick": {"customer_id": c["id"]}} for c in q.customers])
        return r
    handler = HANDLERS.get(q.intent)
    if not handler:
        return not_understood(q, r)
    handler(conn, q, r)
    if q.nav_verb == "strong" and q.customer and not r.navigate and q.intent in ("customer_info", "dues", "contact", "sales"):
        r.navigate = f"#/customers/{q.customer['id']}"
    return r


def not_understood(q, r):
    r.say = q.t("Sorry, I did not get that. Did you mean one of these? Tap one — I will remember it for next time.",
                "மன்னிக்கவும், புரியவில்லை. இவற்றில் ஒன்றா? ஒன்றைத் தொடுங்கள் — அடுத்த முறைக்கு நினைவில் வைப்பேன்.")
    guesses = [k for k, _ in sorted(q.scores.items(), key=lambda kv: -kv[1]) if k in CANONICAL][:3]
    for k in guesses + [k for k in ("today", "sales", "dues", "analysis", "top_products", "collections") if k not in guesses]:
        if len(r.suggestions) >= 5:
            break
        r.suggestions.append({"label": q.t(*CANONICAL[k]), "ask": q.text, "teach": k})
    r.suggestions.append({"label": q.t("What can you do?", "என்ன செய்ய முடியும்?"), "ask": q.t("What can you do?", "என்ன செய்ய முடியும்?")})
    return r


def understood_info(q):
    intent = "navigate" if q.nav else q.intent
    label = {"navigate": ("Open a page", "பக்கம் திற"), "doc": ("Bill / estimate", "பில் / மதிப்பீடு"),
             "guide": ("How to", "வழிகாட்டி"), "page_help": ("This page", "இந்தப் பக்கம்")}.get(intent)
    if not label and intent in CANONICAL:
        label = {"today": ("Today", "இன்று"), "sales": ("Sales", "விற்பனை"), "collections": ("Money received", "வசூல்"),
                 "dues": ("Who owes money", "பாக்கி"), "top_products": ("Top products", "அதிகம் விற்றவை"),
                 "top_customers": ("Top customers", "முக்கிய வாடிக்கையாளர்கள்"), "estimates": ("Estimates", "மதிப்பீடுகள்"),
                 "gst": ("GST", "ஜிஎஸ்டி"), "analysis": ("Analysis", "பகுப்பாய்வு"), "unpriced": ("Missing prices", "விலை இல்லாதவை"),
                 "staff": ("Staff", "பணியாளர்கள்"), "customers_count": ("Customers", "வாடிக்கையாளர்கள்")}.get(intent)
    if not label:
        label = {"customer_info": ("Customer", "வாடிக்கையாளர்"), "contact": ("Contact", "தொடர்பு"), "price": ("Price", "விலை"),
                 "help": ("Help", "உதவி"), "greeting": ("Hello", "வணக்கம்"), "thanks": ("Thanks", "நன்றி")}.get(intent, ("", ""))
    show_period = intent in ("sales", "collections", "top_products", "top_customers", "estimates", "gst", "staff",
                             "customers_count", "analysis") and q.period
    return {"intent": intent, "label": q.t(*label),
            "period": (q.period[3] if q.lang == "en" else q.period[4]) if show_period else None,
            "customer": q.customer["name"] if q.customer else None,
            "product": (q.product["name"] + (f" ({q.variant['name']})" if q.variant else "")) if q.product else None,
            "text": q.text}


# ============================================================================================ API
@bp.post("/ask")
def ask():
    d = request.get_json(silent=True) or {}
    text = clean_text(d.get("text"), "text", required=True, max_len=300, label="Question")
    lang = str(d.get("lang") or "en-IN")[:10]
    ctx = dict(d.get("context")) if isinstance(d.get("context"), dict) else {}
    ctx["page"] = str(d.get("page") or "")[:160]
    forced = d.get("intent") if d.get("intent") in INTENTS else None
    pick = d.get("pick") if isinstance(d.get("pick"), dict) else {}
    alts = [str(a).strip()[:300] for a in d.get("alts", []) if isinstance(a, str) and a.strip()] if isinstance(d.get("alts"), list) else []
    conn = get_db()
    q = None
    for t in [text] + [a for a in alts[:4] if a.lower() != text.lower()]:
        cand = understand(conn, t, lang, ctx, forced, pick)
        if q is None:
            q = cand
        if cand.intent or cand.nav:  # the first hearing that makes sense
            q = cand
            break
    r = answer(conn, q)
    out = r.as_dict()
    if q.lang == "ta":  # for a phone without a Tamil voice: the same answer in English
        q_en = copy.copy(q)
        q_en.lang = "en"
        r_en = answer(conn, q_en)
        out["speak_en"] = r_en.speak or r_en.say
    new_ctx = {"intent": q.intent if q.intent in HANDLERS else ctx.get("intent"),
               "period": q.period[0], "period_extra": q.period_extra,
               "customer_id": q.customer["id"] if q.customer else None,
               "product_ids": [p["id"] for p in q.products] or None, "variant_id": q.variant["id"] if q.variant else None}
    return jsonify(reply=out, understood=understood_info(q), context=new_ctx)


@bp.post("/teach")
def teach():
    """"When I say this, I mean that": remembered for the whole shop (in the voice memory)."""
    d = request.get_json(silent=True) or {}
    text = clean_text(d.get("text"), "text", required=True, max_len=300, label="Question")
    intent = d.get("intent")
    if intent not in INTENTS:
        raise ApiError("Unknown meaning", field="intent")
    learned = voice_memory.remember(get_db(), "intent", text, intent, str(d.get("lang") or "")[:10])
    return jsonify(ok=True, learned=learned)


@bp.get("/insights")
def insights():
    """What the assistant notices by itself today (the Home "AI highlights")."""
    q = Q("", request.args.get("lang", "en-IN"))
    conn = get_db()
    f = today_facts(conn)
    s, dues = f["sales"], f["dues"]
    out = []
    trend = ""
    if f["sales_y"]:
        trend = " " + q.t(f"({'up' if s['total'] >= f['sales_y'] else 'down'} from {inr(f['sales_y'])} yesterday)", f"(நேற்று {inr(f['sales_y'])})")
    out.append({"icon": "receipt", "tone": "", "text": q.t(f"Sales today: {inr(s['total'])}", f"இன்று விற்பனை: {inr(s['total'])}") + trend,
                "ask": q.t("Today's sales", "இன்று விற்பனை எவ்வளவு?")})
    out.append({"icon": "wallet", "tone": "", "text": q.t(f"Money received today: {inr(f['received'])}", f"இன்று வசூல்: {inr(f['received'])}"),
                "ask": q.t("Money received today", "இன்று வசூல்")})
    if dues["overdue"]:
        top = next((x for x in f["owing"] if x["overdue"]), None)
        out.append({"icon": "alert", "tone": "danger",
                    "text": q.t(f"{inr(dues['overdue'])} overdue on {plural(dues['overdue_n'], 'bill')}" + (f" — most with {top['name']}" if top else ""),
                                f"{dues['overdue_n']} பில்களில் {inr(dues['overdue'])} காலதாமதம்" + (f" — அதிகம் {top['name']}" if top else "")),
                    "ask": q.t("Who owes money?", "யார் பாக்கி வைத்திருக்கிறார்கள்?")})
    if f["expiring"]:
        out.append({"icon": "clock", "tone": "warn", "text": q.t(f"{plural(len(f['expiring']), 'estimate')} expire within 3 days — call them",
                                                                f"{len(f['expiring'])} மதிப்பீடுகள் 3 நாட்களில் காலாவதி — அழைக்கவும்"),
                    "ask": q.t("Estimates expiring", "காலாவதியாகும் மதிப்பீடுகள்")})
    if f["best_week"]:
        out.append({"icon": "package", "tone": "", "text": q.t(f"Best seller this week: {f['best_week']['name']}", f"இந்த வாரம் அதிகம் விற்றது: {f['best_week']['name']}"),
                    "ask": q.t("Top products this week", "இந்த வாரம் அதிகம் விற்ற பொருட்கள்")})
    if f["unpriced"]:
        out.append({"icon": "rupee", "tone": "warn", "text": q.t(f"{plural(len(f['unpriced']), 'product')} without a price", f"{len(f['unpriced'])} பொருட்களுக்கு விலை இல்லை"),
                    "ask": q.t("Products without a price", "விலை இல்லாத பொருட்கள்")})
    return jsonify(items=out, greeting=greeting(q), examples=EXAMPLES[q.lang])
