// Tamil helpers for the voice assistant.
// The speech engine writes what it hears in Tamil script — including the English shop words people say in Tamil
// ("பிளைவுட்" for plywood, "டோர்" for door). These helpers turn Tamil script into English letters and compare
// words by how they SOUND, so "பிளைவுட்" matches "Plywood" and "மதுரை" matches "Madurai".

export const hasTamil = (t) => /[஀-௿]/.test(String(t || ""));

const VOWELS = { "அ": "a", "ஆ": "a", "இ": "i", "ஈ": "ee", "உ": "u", "ஊ": "oo", "எ": "e", "ஏ": "e", "ஐ": "ai", "ஒ": "o", "ஓ": "o", "ஔ": "au" };
const SIGNS = { "ா": "a", "ி": "i", "ீ": "ee", "ு": "u", "ூ": "oo", "ெ": "e", "ே": "e", "ை": "ai", "ொ": "o", "ோ": "o", "ௌ": "au" };
// consonant: [sound at the start / doubled, softer sound between vowels]
const CONS = { "க": ["k", "g"], "ங": ["ng", "ng"], "ச": ["s", "s"], "ஞ": ["nj", "nj"], "ட": ["t", "d"], "ண": ["n", "n"], "த": ["th", "dh"],
  "ந": ["n", "n"], "ப": ["p", "b"], "ம": ["m", "m"], "ய": ["y", "y"], "ர": ["r", "r"], "ல": ["l", "l"], "வ": ["v", "v"], "ழ": ["zh", "zh"],
  "ள": ["l", "l"], "ற": ["r", "r"], "ன": ["n", "n"], "ஜ": ["j", "j"], "ஷ": ["sh", "sh"], "ஸ": ["s", "s"], "ஹ": ["h", "h"] };
const VIRAMA = "்";
const DIGITS = "௦௧௨௩௪௫௬௭௮௯";

/** Tamil script → English letters ("ரவி குமார்" → "Ravi Kumar", "மதுரை" → "Madhurai"); other text is kept. */
export function toLatin(text) {
  const s = String(text || "");
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (DIGITS.includes(ch)) { out += String(DIGITS.indexOf(ch)); continue; }
    if (VOWELS[ch]) { out += VOWELS[ch]; continue; }
    if (ch === "ஃ") { if (s[i + 1] !== "ப") out += "h"; continue; } // ஃப = f
    const c = CONS[ch];
    if (!c) { out += SIGNS[ch] ?? (ch === VIRAMA ? "" : ch); continue; }
    const prev = s[i - 1], next = s[i + 1];
    const afterVowel = i > 0 && (VOWELS[prev] || SIGNS[prev] || (CONS[prev] && next !== VIRAMA && prev !== VIRAMA)) && !/\s/.test(prev);
    const afterNasal = prev === VIRAMA && ["ங", "ஞ", "ந", "ண", "ம", "ன"].includes(s[i - 2]);
    const doubled = prev === VIRAMA && s[i - 2] === ch;          // the 2nd of a pair (க்க): hard
    const pairStart = next === VIRAMA && s[i + 2] === ch;        // the 1st of a pair: hard too
    let sound = (afterVowel || afterNasal) && !doubled && !pairStart ? c[1] : c[0];
    if (ch === "த" && pairStart) sound = "";                     // த்த reads "th" (முத்து → Muthu)
    if (ch === "ப" && prev === "ஃ") sound = "f";
    if (ch === "ச" && afterNasal) sound = "j";
    out += sound;
    if (next === VIRAMA) { i++; continue; }          // no vowel
    if (SIGNS[next]) { out += SIGNS[next]; i++; continue; }
    out += "a";                                       // the built-in "a"
  }
  return out.replace(/(^|\s)([a-z])/g, (m, sp, l) => sp + l.toUpperCase());
}

/** A word's sound skeleton: voiced/unvoiced and similar sounds merged, vowels after the first letter dropped
 *  ("plywood" / "pilaivut" → "plvt", "teak" / "thekku" → "tk", "window" / "vindo" → "vnt"). */
export function soundOf(word) {
  let s = String(word || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!s) return "";
  s = s.replace(/ph/g, "p").replace(/[tdkgb]h/g, (m) => m[0]).replace(/sh|ch|zh/g, (m) => (m === "zh" ? "l" : "s")).replace(/wh/g, "v").replace(/h/g, "")
    .replace(/[gqc]/g, "k").replace(/x/g, "ks").replace(/d/g, "t").replace(/b/g, "p").replace(/w/g, "v").replace(/f/g, "p").replace(/[jz]/g, "s").replace(/y/g, "i");
  return (s[0] + s.slice(1).replace(/[aeiou]/g, "")).replace(/(.)\1+/g, "$1");
}

/** Edit distance with an early stop at `max`. */
export function lev(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Do two words sound the same? (works across Tamil script and English letters) */
export function soundsAlike(a, b) {
  const x = soundOf(hasTamil(a) ? toLatin(a) : a), y = soundOf(hasTamil(b) ? toLatin(b) : b);
  if (x.length < 2 || y.length < 2) return false;
  return x === y || (Math.min(x.length, y.length) >= 3 && lev(x, y, 1) <= 1);
}

/** The best of `known` (e.g. cities) that sounds like `said`, or null. */
export function closestBySound(said, known) {
  const s = soundOf(hasTamil(said) ? toLatin(said) : said);
  if (s.length < 2) return null;
  let best = null, bestD = 9;
  for (const k of known) {
    const d = lev(s, soundOf(k), 1);
    if (d < bestD) { best = k; bestD = d; }
  }
  return bestD === 0 || (bestD === 1 && s.length >= 3) ? best : null;
}
