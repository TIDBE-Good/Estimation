"""Tamil helpers for understanding questions (the same rules as static/js/tamil.js).

Speech in Tamil often carries English shop words written in Tamil script ("சேல்ஸ்" for sales, "பிளைவுட்" for
plywood). to_latin() writes Tamil in English letters and sound_of() reduces a word to how it sounds, so those words
can be matched with English ones.
"""
import re

_TA = re.compile(r"[஀-௿]")
VOWELS = {"அ": "a", "ஆ": "a", "இ": "i", "ஈ": "ee", "உ": "u", "ஊ": "oo", "எ": "e", "ஏ": "e", "ஐ": "ai", "ஒ": "o", "ஓ": "o",
          "ஔ": "au"}
SIGNS = {"ா": "a", "ி": "i", "ீ": "ee", "ு": "u", "ூ": "oo", "ெ": "e", "ே": "e", "ை": "ai", "ொ": "o", "ோ": "o", "ௌ": "au"}
CONS = {"க": ("k", "g"), "ங": ("ng", "ng"), "ச": ("s", "s"), "ஞ": ("nj", "nj"), "ட": ("t", "d"), "ண": ("n", "n"),
        "த": ("th", "dh"), "ந": ("n", "n"), "ப": ("p", "b"), "ம": ("m", "m"), "ய": ("y", "y"), "ர": ("r", "r"),
        "ல": ("l", "l"), "வ": ("v", "v"), "ழ": ("zh", "zh"), "ள": ("l", "l"), "ற": ("r", "r"), "ன": ("n", "n"),
        "ஜ": ("j", "j"), "ஷ": ("sh", "sh"), "ஸ": ("s", "s"), "ஹ": ("h", "h")}
VIRAMA = "்"
DIGITS = "௦௧௨௩௪௫௬௭௮௯"
NASALS = {"ங", "ஞ", "ந", "ண", "ம", "ன"}


def has_tamil(text):
    return bool(_TA.search(str(text or "")))


def to_latin(text):
    """Tamil script -> English letters ("ரவி குமார்" -> "ravi kumar"); other characters are kept."""
    s = str(text or "")
    out = []
    i = 0
    while i < len(s):
        ch = s[i]
        if ch in DIGITS:
            out.append(str(DIGITS.index(ch)))
        elif ch in VOWELS:
            out.append(VOWELS[ch])
        elif ch == "ஃ":
            if i + 1 >= len(s) or s[i + 1] != "ப":
                out.append("h")
        elif ch in CONS:
            prev = s[i - 1] if i > 0 else ""
            nxt = s[i + 1] if i + 1 < len(s) else ""
            after_vowel = i > 0 and (prev in VOWELS or prev in SIGNS or (prev in CONS and nxt != VIRAMA)) and not prev.isspace()
            after_nasal = prev == VIRAMA and i >= 2 and s[i - 2] in NASALS
            doubled = prev == VIRAMA and i >= 2 and s[i - 2] == ch
            pair_start = nxt == VIRAMA and i + 2 < len(s) and s[i + 2] == ch
            sound = CONS[ch][1] if (after_vowel or after_nasal) and not doubled and not pair_start else CONS[ch][0]
            if ch == "ச" and after_nasal:
                sound = "j"
            if ch == "த" and pair_start:
                sound = ""
            if ch == "ப" and prev == "ஃ":
                sound = "f"
            out.append(sound)
            if nxt == VIRAMA:
                i += 2
                continue
            if nxt in SIGNS:
                out.append(SIGNS[nxt])
                i += 2
                continue
            out.append("a")
        elif ch in SIGNS:
            out.append(SIGNS[ch])
        elif ch != VIRAMA:
            out.append(ch)
        i += 1
    return "".join(out).lower()


def sound_of(word):
    """A word's sound skeleton ("plywood" / "pilaivut" -> "plvt", "sales" / "sels" -> "sls")."""
    s = re.sub(r"[^a-z]", "", str(word or "").lower())
    if not s:
        return ""
    s = s.replace("ph", "p")
    s = re.sub(r"([tdkgb])h", r"\1", s)
    s = re.sub(r"sh|ch|zh", lambda m: "l" if m.group(0) == "zh" else "s", s)
    s = s.replace("wh", "v").replace("h", "")
    s = re.sub(r"[gqc]", "k", s).replace("x", "ks").replace("d", "t").replace("b", "p").replace("w", "v")
    s = s.replace("f", "p")
    s = re.sub(r"[jz]", "s", s).replace("y", "i")
    s = s[0] + re.sub(r"[aeiou]", "", s[1:])
    return re.sub(r"(.)\1+", r"\1", s)


def lev(a, b, limit=2):
    """Edit distance, stopping early above `limit`."""
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i] + [0] * len(b)
        best = i
        for j in range(1, len(b) + 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] != b[j - 1]))
            best = min(best, cur[j])
        if best > limit:
            return limit + 1
        prev = cur
    return prev[len(b)]


def sounds_alike(a, b):
    """Do two words sound the same? Works across Tamil script and English letters."""
    x = sound_of(to_latin(a) if has_tamil(a) else a)
    y = sound_of(to_latin(b) if has_tamil(b) else b)
    if len(x) < 2 or len(y) < 2:
        return False
    return x == y or (min(len(x), len(y)) >= 3 and lev(x, y, 1) <= 1)


# ------------------------------------------------------------------ orders (the same words as static/js/voicedata.js)
# Tamil numbers: value -> spoken forms; joined forms (இருபத்தைந்து = 25) are made from these below
TA_UNITS = {1: ["ஒன்று", "ஒண்ணு", "ஒன்னு", "ஒன்ணு"], 2: ["இரண்டு", "ரெண்டு", "இரெண்டு", "ரண்டு"],
            3: ["மூன்று", "மூணு", "மூனு"], 4: ["நான்கு", "நாலு", "நாங்கு"], 5: ["ஐந்து", "அஞ்சு", "அஞ்சி"],
            6: ["ஆறு"], 7: ["ஏழு"], 8: ["எட்டு"], 9: ["ஒன்பது", "ஒம்பது", "ஒம்போது"]}
TA_WORD_NUMBERS = {"ஒரு": 1, "ஓர்": 1, "பத்து": 10, "பதினொன்று": 11, "பதினொண்ணு": 11, "பதினொன்னு": 11, "பதினோரு": 11,
                   "பன்னிரண்டு": 12, "பன்னெண்டு": 12, "பனிரெண்டு": 12, "பன்னிரெண்டு": 12, "பனிரண்டு": 12,
                   "பன்னண்டு": 12, "பதிமூன்று": 13, "பதிமூணு": 13, "பதின்மூன்று": 13, "பதினான்கு": 14, "பதினாலு": 14,
                   "பதிநாலு": 14, "பதினைந்து": 15, "பதினஞ்சு": 15, "பதினைஞ்சு": 15, "பதினாறு": 16, "பதினேழு": 17,
                   "பதினெட்டு": 18, "பத்தொன்பது": 19, "பத்தொம்பது": 19, "இருபது": 20, "முப்பது": 30, "நாற்பது": 40,
                   "நாப்பது": 40, "ஐம்பது": 50, "அம்பது": 50, "அய்ம்பது": 50, "அறுபது": 60, "எழுபது": 70,
                   "எண்பது": 80, "தொண்ணூறு": 90, "நூறு": 100, "இருநூறு": 200, "முந்நூறு": 300, "முன்னூறு": 300,
                   "நானூறு": 400, "நாநூறு": 400, "ஐநூறு": 500, "ஐந்நூறு": 500, "அஞ்ஞூறு": 500, "அறுநூறு": 600,
                   "எழுநூறு": 700, "எண்ணூறு": 800, "தொள்ளாயிரம்": 900, "ஆயிரம்": 1000, "பூஜ்ஜியம்": 0, "பூஜ்யம்": 0,
                   "பூஜியம்": 0, "சைபர்": 0, "ஜீரோ": 0, "சுழியம்": 0, "ஸீரோ": 0}
# a tens or hundreds word as it joins the next number: இருபத்து / இருபத்தி + ஐந்து, நூற்றி + இருபது
TA_TENS_STEMS = {20: ["இருபத்து", "இருபத்தி"], 30: ["முப்பத்து", "முப்பத்தி"],
                 40: ["நாற்பத்து", "நாற்பத்தி", "நாப்பத்து", "நாப்பத்தி"],
                 50: ["ஐம்பத்து", "ஐம்பத்தி", "அம்பத்து", "அம்பத்தி"], 60: ["அறுபத்து", "அறுபத்தி"],
                 70: ["எழுபத்து", "எழுபத்தி"], 80: ["எண்பத்து", "எண்பத்தி"],
                 90: ["தொண்ணூற்று", "தொண்ணூற்றி", "தொண்ணூத்து", "தொண்ணூத்தி"]}
TA_HUNDRED_STEMS = {100: ["நூற்று", "நூற்றி", "நூத்து", "நூத்தி"], 200: ["இருநூற்று", "இருநூற்றி", "இருநூத்தி"],
                    300: ["முந்நூற்று", "முன்னூற்று", "முன்னூத்தி"], 400: ["நானூற்று", "நானூத்தி"],
                    500: ["ஐநூற்று", "ஐநூத்தி", "அஞ்ஞூத்தி"], 600: ["அறுநூற்று", "அறுநூத்தி"],
                    700: ["எழுநூற்று", "எழுநூத்தி"], 800: ["எண்ணூற்று", "எண்ணூத்தி"],
                    900: ["தொள்ளாயிரத்து", "தொள்ளாயிரத்தி"], 1000: ["ஆயிரத்து", "ஆயிரத்தி"]}
# English shop words the speech engine writes in Tamil letters (spoken commands and words that are also names,
# such as எஸ் for the initial S, are left out)
TA_LOAN_PHRASES = [("வாட்டர் ப்ரூஃப்", "waterproof"), ("வாட்டர் புரூப்", "waterproof"),
                   ("வாட்டர் ப்ரூப்", "waterproof"), ("எம் எம்", "mm"), ("எம் டி எஃப்", "mdf"),
                   ("யு பி வி சி", "upvc"), ("பி வி சி", "pvc"), ("டி வி", "tv"), ("சன் மைக்கா", "sunmica"),
                   ("லே அவுட்", "layout"), ("உட் ஃபினிஷ்", "wood finish"), ("வுட் ஃபினிஷ்", "wood finish"),
                   ("உட் கிரைன்", "woodgrain"), ("மர நிறம்", "wood finish"), ("மர கலர்", "wood finish"),
                   ("டில்ட் அண்ட் டர்ன்", "tilt and turn"), ("கிளாஸ் டு கிளாஸ்", "glass to glass"),
                   ("பஸ் ஸ்டாண்ட்", "bus stand"), ("டபிள்யூ பி சி", "wpc")]
TA_LOAN = {"பிளைவுட்": "plywood", "ப்ளைவுட்": "plywood", "பிளைவுட்டு": "plywood", "பிளைஉட்": "plywood",
           "ப்ளைஉட்": "plywood", "பிளை": "ply", "ப்ளை": "ply", "பிளைவுட்ஸ்": "plywood", "கமர்ஷியல்": "commercial",
           "கமர்சியல்": "commercial", "கமர்ஷல்": "commercial", "கமர்ஷியள்": "commercial",
           "வாட்டர்ப்ரூஃப்": "waterproof", "வாட்டர்ப்ரூப்": "waterproof", "வாட்டர்புரூப்": "waterproof",
           "வாட்டர்புரூஃப்": "waterproof", "வாட்டர்": "water", "ப்ரூஃப்": "proof", "புரூப்": "proof",
           "ப்ரூப்": "proof", "மெரைன்": "marine", "மரைன்": "marine", "டோர்": "door", "டோரு": "door",
           "டோர்ஸ்": "doors", "ஃப்ளஷ்": "flush", "பிளஷ்": "flush", "ப்ளஷ்": "flush", "ஃபிளஷ்": "flush",
           "பிளாஷ்": "flush", "மெம்ப்ரேன்": "membrane", "மெம்பிரேன்": "membrane", "மெம்ப்ரைன்": "membrane",
           "விண்டோ": "window", "விண்டோஸ்": "windows", "வின்டோ": "window", "யுபிவிசி": "upvc", "யூபிவிசி": "upvc",
           "யுபிவிசீ": "upvc", "பிவிசி": "pvc", "பீவிசி": "pvc", "அலுமினியம்": "aluminium", "அலுமினிய": "aluminium",
           "அலுமினம்": "aluminium", "லேமினேட்": "laminate", "லாமினேட்": "laminate", "லேமினேட்டட்": "laminated",
           "சன்மைக்கா": "sunmica", "சன்மிக்கா": "sunmica", "மைக்கா": "mica", "வெனீர்": "veneer", "வினீர்": "veneer",
           "வெனியர்": "veneer", "எம்டிஎஃப்": "mdf", "எம்டிஎப்": "mdf", "போர்டு": "board", "போர்ட்": "board",
           "ஷீட்": "sheet", "சீட்": "sheet", "ஷீட்ஸ்": "sheets", "ஃபிரேம்": "frame", "பிரேம்": "frame",
           "ஃப்ரேம்": "frame", "கிச்சன்": "kitchen", "வார்ட்ரோப்": "wardrobe", "வார்ட்ரோப்ஸ்": "wardrobe",
           "டிவி": "tv", "டீவி": "tv", "யூனிட்": "unit", "டீக்": "teak", "பைன்": "pine", "ஓக்": "oak", "சைஸ்": "size",
           "சைசு": "size", "கலர்": "colour", "கலரு": "colour", "எம்எம்": "mm", "மிமீ": "mm", "மில்லி": "mm",
           "மில்லிமீட்டர்": "mm", "இஞ்ச்": "inch", "இன்ச்": "inch", "இஞ்சு": "inch", "ஃபீட்": "feet", "பீட்": "feet",
           "ஃபீட்டு": "feet", "செமீ": "cm", "சென்டிமீட்டர்": "cm", "நம்பர்": "number", "நெம்பர்": "number",
           "போன்": "phone", "ஃபோன்": "phone", "மொபைல்": "mobile", "அட்ரஸ்": "address", "அட்ரசு": "address",
           "டவுன்": "town", "ரோடு": "road", "ரோட்": "road", "ஸ்ட்ரீட்": "street", "ஸ்டிரீட்": "street",
           "காலனி": "colony", "கிராஸ்": "cross", "மெயின்": "main", "லேஅவுட்": "layout", "லேவுட்": "layout",
           "ஸ்லைடர்": "slider", "ஸ்லைடிங்": "sliding", "கேஸ்மென்ட்": "casement", "கேஸ்மெண்ட்": "casement",
           "லூவர்": "louver", "லூவர்ஸ்": "louvers", "வில்லா": "villa", "ஃப்ரெஞ்ச்": "french", "பிரெஞ்சு": "french",
           "ஃபோல்டிங்": "folding", "போல்டிங்": "folding", "டில்ட்": "tilt", "டர்ன்": "turn", "கிளாஸ்": "glass",
           "கண்ணாடி": "glass", "வைட்": "white", "ஒயிட்": "white", "வொயிட்": "white", "பிளாக்": "black",
           "ப்ளாக்": "black", "பிரவுன்": "brown", "ப்ரவுன்": "brown", "பிரௌன்": "brown", "கிரே": "grey",
           "க்ரே": "grey", "ஐவரி": "ivory", "கிரீம்": "cream", "க்ரீம்": "cream", "வால்நட்": "walnut",
           "நேச்சுரல்": "natural", "நேச்சரல்": "natural", "மஹோகனி": "mahogany", "மகோகனி": "mahogany", "ப்ளூ": "blue",
           "புளூ": "blue", "ரெட்": "red", "க்ரீன்": "green", "கிரீன்": "green", "எல்லோ": "yellow", "யெல்லோ": "yellow",
           "பிங்க்": "pink", "மெரூன்": "maroon", "பீஜ்": "beige", "ப்ரான்ஸ்": "bronze", "பிரான்ஸ்": "bronze",
           "உட்": "wood", "வுட்": "wood", "ஃபினிஷ்": "finish", "பினிஷ்": "finish", "கிரைன்": "grain",
           "க்ரைன்": "grain", "ரப்பர்": "rubber", "ரப்பர்வுட்": "rubberwood", "ஃப்ளெக்ஸி": "flexi",
           "பிளெக்ஸி": "flexi", "ஷட்டரிங்": "shuttering", "சென்ட்ரிங்": "centring", "பிர்ச்": "birch",
           "பிரீலாம்": "prelam", "ப்ரீலாம்": "prelam", "பிளைன்": "plain", "ப்ளைன்": "plain", "பிரிண்டட்": "printed",
           "பிரின்டட்": "printed", "பெயிண்டட்": "painted", "டபுள்": "double", "டிரிபிள்": "triple",
           "ட்ரிபிள்": "triple", "மாடுலர்": "modular", "இன்டீரியர்": "interior", "இன்டீரியர்ஸ்": "interiors",
           "டபிள்யூபிசி": "wpc", "டபிள்யுபிசி": "wpc", "ஹைப்ரிட்": "hybrid", "என்ஜினியர்டு": "engineered",
           "சால்": "sal", "தேக்கு": "teak", "தேக்கும்": "teak", "மரம்": "wood", "கதவு": "door", "கதவுகள்": "doors",
           "ஜன்னல்": "window", "ஜன்னல்கள்": "windows", "அலமாரி": "wardrobe", "பீரோ": "wardrobe", "சமையலறை": "kitchen",
           "பலகை": "board", "ஒட்டுப்பலகை": "plywood", "நீர்புகா": "waterproof", "சட்டம்": "frame", "நிலை": "frame",
           "நிறம்": "colour", "அளவு": "size", "தடிமன்": "thickness", "டிக்னஸ்": "thickness", "திக்னஸ்": "thickness",
           "மாடல்": "model", "ஃபாயில்": "foil", "பாயில்": "foil", "ஃபாய்ல்": "foil", "டிசைன்": "design",
           "க்ரூவ்": "groove", "பேனல்": "panel", "பாயிண்ட்": "point", "பாய்ண்ட்": "point", "புள்ளி": "point",
           "டாட்": "dot", "டஜன்": "dozen", "அண்ட்": "and"}

VOWEL_SIGN = {"அ": "", "ஆ": "ா", "இ": "ி", "ஈ": "ீ", "உ": "ு", "ஊ": "ூ", "எ": "ெ", "ஏ": "ே", "ஐ": "ை", "ஒ": "ொ",
              "ஓ": "ோ", "ஔ": "ௌ"}


def _fuse(stem, word):
    """இருபத்து + ஐந்து -> இருபத்தைந்து: a joining vowel takes the place of the stem's last u/i."""
    if word[0] in VOWEL_SIGN:
        return (stem[:-1] if stem[-1] in "ுி" else stem) + VOWEL_SIGN[word[0]] + word[1:]
    return stem + word


TA_NUMBERS = dict(TA_WORD_NUMBERS)
for _v, _forms in TA_UNITS.items():
    TA_NUMBERS.update({f: _v for f in _forms})
for _t, _stems in TA_TENS_STEMS.items():
    for _s in _stems:
        for _v, _forms in TA_UNITS.items():
            TA_NUMBERS.update({_fuse(_s, f): _t + _v for f in _forms})
            TA_NUMBERS.update({_s + f: _t + _v for f in _forms})
TA_STEMS = {s: v for table in (TA_TENS_STEMS, TA_HUNDRED_STEMS) for v, stems in table.items() for s in stems}
EN_SMALL = ("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen "
            "seventeen eighteen nineteen").split()
EN_TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split()
_TA_DIGITS = str.maketrans(DIGITS, "0123456789")
# பத்து (10) is often heard as பாத்து before a unit
_TEN_HEARD = re.compile(r"(?<!\S)பாத்து (?=(?:ஷீட்|சீட்|ஷீட்ஸ்|சீட்ஸ்|நம்பர்|பீஸ்|பீசு|செட்|யூனிட்)(?!\S))")


def _en(n):
    """25 -> "twenty five", 120 -> "one hundred twenty": English number words the order rules already read."""
    if n >= 1000:
        return _en(n // 1000) + " thousand" + (" " + _en(n % 1000) if n % 1000 else "")
    if n >= 100:
        return EN_SMALL[n // 100] + " hundred" + (" " + _en(n % 100) if n % 100 else "")
    if n >= 20:
        return EN_TENS[n // 10 - 2] + (" " + EN_SMALL[n % 10] if n % 10 else "")
    return EN_SMALL[n]


def _small(base):
    """"எட்ட" (a number word without its last vowel) -> 8."""
    for end in ("ு", "ி", ""):
        v = TA_NUMBERS.get(base + end)
        if v is not None and v < 100:
            return v
    return None


def number_words(word):
    """One Tamil word as English number words, or None: பதினெட்டு -> "eighteen", எட்டுக்கு -> "eight by",
    எட்டடி -> "eight feet", ஏழரை -> "seven and a half", நூற்றி -> "one hundred" (the next word adds to it)."""
    by = ""
    if len(word) > 4 and word.endswith("க்கு"):
        word, by = word[:-4], " by"
    if word in TA_NUMBERS:
        return _en(TA_NUMBERS[word]) + by
    if word in TA_STEMS:
        return _en(TA_STEMS[word]) + by
    for end, says in (("டி", " feet"), ("ரை", " and a half")):
        if len(word) > 2 and word.endswith(end):
            n = _small(word[:-len(end)])
            if n is not None:
                return _en(n) + says + by
    return None


def order_words(text):
    """Tamil in a spoken order, made readable for the English order rules: numbers become English number words
    (பதினெட்டு -> eighteen, இருபத்தைந்து -> twenty five, எட்டுக்கு நாலு -> eight by four) and English shop words written
    in Tamil letters become English (பிளைவுட் -> plywood, எம் எம் -> mm, சீட் -> sheet). Other words are kept."""
    if not has_tamil(text):
        return text
    s = " " + _TEN_HEARD.sub("பத்து ", str(text).translate(_TA_DIGITS)) + " "
    for said, means in TA_LOAN_PHRASES:
        s = s.replace(f" {said} ", f" {means} ")
    out = []
    for w in s.split():
        n = number_words(w) if has_tamil(w) else None
        out.append(n if n is not None else TA_LOAN.get(w, w))
    return " ".join(out)

