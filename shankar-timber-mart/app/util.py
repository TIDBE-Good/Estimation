"""Shared helpers: time, money, validation, Indian states."""
import os
import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP, InvalidOperation


class ApiError(Exception):
    """Raised anywhere in request handling; rendered as JSON {error, field}."""

    def __init__(self, message, status=400, field=None, code=None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.field = field
        self.code = code


# ---------------------------------------------------------------- time
def _offset():
    raw = os.environ.get("APP_UTC_OFFSET", "+05:30")
    m = re.fullmatch(r"([+-])(\d{1,2}):?(\d{2})", raw.strip())
    if not m:
        return timezone(timedelta(hours=5, minutes=30))
    sign = 1 if m.group(1) == "+" else -1
    return timezone(sign * timedelta(hours=int(m.group(2)), minutes=int(m.group(3))))


LOCAL_TZ = _offset()


def now():
    return datetime.now(LOCAL_TZ).replace(tzinfo=None, microsecond=0)


def now_str():
    return now().strftime("%Y-%m-%d %H:%M:%S")


def today_str():
    return now().strftime("%Y-%m-%d")


def parse_date(value, field="date", required=True):
    if value in (None, ""):
        if required:
            raise ApiError("Please choose a date", field=field)
        return None
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").strftime("%Y-%m-%d")
    except ValueError:
        raise ApiError("Date is not valid", field=field)


def parse_time(value, field="time"):
    if not value:
        return now().strftime("%H:%M:%S")
    v = str(value)
    for fmt in ("%H:%M:%S", "%H:%M"):
        try:
            return datetime.strptime(v, fmt).strftime("%H:%M:%S")
        except ValueError:
            pass
    raise ApiError("Time is not valid", field=field)


def financial_year(date_str=None):
    """Indian FY label like '26-27' (April to March)."""
    d = datetime.strptime(date_str, "%Y-%m-%d") if date_str else now()
    start = d.year if d.month >= 4 else d.year - 1
    return f"{start % 100:02d}-{(start + 1) % 100:02d}"


# ---------------------------------------------------------------- money
TWO = Decimal("0.01")
THREE = Decimal("0.001")


def D(value, field=None, default=None):
    if value is None or value == "":
        if default is not None:
            return Decimal(str(default))
        raise ApiError("A number is required", field=field)
    try:
        d = Decimal(str(value).replace(",", "").strip())
    except (InvalidOperation, ValueError):
        raise ApiError("Please enter a valid number", field=field)
    if not d.is_finite():
        raise ApiError("Please enter a valid number", field=field)
    return d


def r2(d):
    return Decimal(d).quantize(TWO, rounding=ROUND_HALF_UP)


def r3(d):
    return Decimal(d).quantize(THREE, rounding=ROUND_HALF_UP)


def f2(d):
    return float(r2(d))


_ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
         "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen",
         "Eighteen", "Nineteen"]
_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]


def _two(n):
    if n < 20:
        return _ONES[n]
    return (_TENS[n // 10] + (" " + _ONES[n % 10] if n % 10 else "")).strip()


def _three(n):
    h, rest = divmod(n, 100)
    parts = []
    if h:
        parts.append(_ONES[h] + " Hundred")
    if rest:
        parts.append(_two(rest))
    return " ".join(parts)


def int_to_indian_words(n):
    if n == 0:
        return "Zero"
    parts = []
    crore, n = divmod(n, 10_000_000)
    lakh, n = divmod(n, 100_000)
    thousand, n = divmod(n, 1000)
    if crore:
        parts.append(int_to_indian_words(crore) + " Crore")
    if lakh:
        parts.append(_two(lakh) + " Lakh")
    if thousand:
        parts.append(_two(thousand) + " Thousand")
    if n:
        parts.append(_three(n))
    return " ".join(parts)


def amount_in_words(amount):
    amt = r2(D(amount))
    neg = amt < 0
    amt = abs(amt)
    rupees = int(amt)
    paise = int((amt - rupees) * 100)
    words = "Rupees " + int_to_indian_words(rupees)
    if paise:
        words += " and " + _two(paise) + " Paise"
    return ("Minus " if neg else "") + words + " Only"


def inr(amount):
    """Indian grouping: 1,23,45,678.90"""
    amt = r2(D(amount))
    neg = amt < 0
    s = f"{abs(amt):.2f}"
    whole, frac = s.split(".")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        whole = ",".join(groups) + "," + tail
    return ("-" if neg else "") + whole + "." + frac


def fmt_num(value, places=3):
    d = Decimal(str(value))
    s = f"{d:.{places}f}".rstrip("0").rstrip(".")
    return s or "0"


# ---------------------------------------------------------------- validation
STATES = [
    ("01", "Jammu and Kashmir"), ("02", "Himachal Pradesh"), ("03", "Punjab"), ("04", "Chandigarh"),
    ("05", "Uttarakhand"), ("06", "Haryana"), ("07", "Delhi"), ("08", "Rajasthan"),
    ("09", "Uttar Pradesh"), ("10", "Bihar"), ("11", "Sikkim"), ("12", "Arunachal Pradesh"),
    ("13", "Nagaland"), ("14", "Manipur"), ("15", "Mizoram"), ("16", "Tripura"),
    ("17", "Meghalaya"), ("18", "Assam"), ("19", "West Bengal"), ("20", "Jharkhand"),
    ("21", "Odisha"), ("22", "Chhattisgarh"), ("23", "Madhya Pradesh"), ("24", "Gujarat"),
    ("26", "Dadra and Nagar Haveli and Daman and Diu"), ("27", "Maharashtra"),
    ("29", "Karnataka"), ("30", "Goa"), ("31", "Lakshadweep"), ("32", "Kerala"),
    ("33", "Tamil Nadu"), ("34", "Puducherry"), ("35", "Andaman and Nicobar Islands"),
    ("36", "Telangana"), ("37", "Andhra Pradesh"), ("38", "Ladakh"), ("97", "Other Territory"),
]
STATE_BY_CODE = dict(STATES)
CODE_BY_STATE = {name.lower(): code for code, name in STATES}

_GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
GSTIN_RE = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")


def gstin_checksum_char(first14):
    total = 0
    for i, ch in enumerate(first14):
        v = _GST_CHARS.index(ch) * (2 if i % 2 else 1)
        total += v // 36 + v % 36
    return _GST_CHARS[(36 - total % 36) % 36]


def normalize_gstin(value, field="gstin"):
    if not value:
        return ""
    v = re.sub(r"\s+", "", str(value)).upper()
    if not GSTIN_RE.match(v):
        raise ApiError("GSTIN should be 15 characters like 33ABCDE1234F1Z5", field=field)
    if v[:2] not in STATE_BY_CODE:
        raise ApiError("GSTIN state code is not valid", field=field)
    if gstin_checksum_char(v[:14]) != v[14]:
        raise ApiError("GSTIN check digit is wrong — please re-check the number", field=field)
    return v


def normalize_phone(value, field="phone", required=True):
    if not value:
        if required:
            raise ApiError("Phone number is required", field=field)
        return ""
    if not re.fullmatch(r"\+?[\d\s\-().]+", str(value).strip()):
        raise ApiError("Phone number can contain only numbers", field=field)
    digits = re.sub(r"\D", "", str(value))
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if len(digits) == 11 and digits.startswith("0") and digits[1] in "6789":
        digits = digits[1:]
    if len(digits) == 10 and digits[0] in "6789":
        return digits
    if len(digits) == 11 and digits.startswith("0"):
        return digits  # landline with STD code, e.g. 04222345678
    raise ApiError("Enter a 10-digit mobile number (or landline with STD code)", field=field)


EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def normalize_email(value, field="email"):
    if not value:
        return ""
    v = str(value).strip()
    if not EMAIL_RE.match(v) or len(v) > 120:
        raise ApiError("Email address is not valid", field=field)
    return v.lower()


def clean_text(value, field, required=False, max_len=500, label=None):
    v = (str(value).strip() if value is not None else "")
    v = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", v)
    if required and not v:
        raise ApiError(f"{label or field.replace('_', ' ').title()} is required", field=field)
    if len(v) > max_len:
        raise ApiError(f"{label or field.replace('_', ' ').title()} is too long (max {max_len})", field=field)
    return v


def resolve_state(state=None, state_code=None):
    """Returns (state_name, code). Accepts either."""
    if state_code and str(state_code).zfill(2) in STATE_BY_CODE:
        c = str(state_code).zfill(2)
        return STATE_BY_CODE[c], c
    if state:
        c = CODE_BY_STATE.get(str(state).strip().lower())
        if c:
            return STATE_BY_CODE[c], c
    raise ApiError("Please choose a valid state", field="state")


def to_bool(v):
    if isinstance(v, bool):
        return v
    if v is None:
        return False
    return str(v).lower() in ("1", "true", "yes", "on")


def model_key(value):
    """Comparison key for product model numbers: 'DX-101', 'dx 101' and 'DX101' are the same model
    (speech recognition cannot tell them apart)."""
    return re.sub(r"[^0-9a-z]", "", str(value or "").lower())


def normalize_model_no(value, field="model_no"):
    v = re.sub(r"\s+", " ", clean_text(value, field, max_len=30, label="Model number")).upper()
    if v and not re.fullmatch(r"[0-9A-Z][0-9A-Z ./-]*", v):
        raise ApiError("Model number can only use letters, digits, space, - / .", field=field)
    if v and not re.search(r"\d", v):
        raise ApiError("Model number must contain at least one digit (e.g. DX-101)", field=field)
    return v or None
