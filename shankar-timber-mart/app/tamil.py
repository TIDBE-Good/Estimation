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
