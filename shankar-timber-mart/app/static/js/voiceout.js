// Speaking aloud, for the voice assistants: the clearest installed voice with an Indian accent, numbers read the Indian
// way ("one lakh four thousand", "8 by 4"), and the voice someone picked in "Mic & voice" (kept on this device).
// English: English (India) voices first (Edge: Neerja, Prabhat; Windows: Heera, Ravi), then Chrome's Google हिन्दी voice,
// which reads English with an Indian accent, then any other English voice. Tamil: any Tamil voice (Edge: Pallavi, Valluvar).

const ls = { get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const KEY = { en: "stm_voice_out_en", ta: "stm_voice_out_ta" };
const side = (lang) => (/^ta/i.test(lang) ? "ta" : "en");

let voices = [];
const load = () => { try { voices = window.speechSynthesis?.getVoices() || []; } catch { voices = []; } };
if (window.speechSynthesis) { load(); window.speechSynthesis.addEventListener?.("voiceschanged", load); }
/** Voices that failed this session (an online voice without internet): passed over until the page is reloaded. */
const failed = new Set();

const langOf = (v) => String(v.lang || "").replace("_", "-").toLowerCase();
const online = (v) => !v.localService || /online|natural|neural/i.test(v.name);
/** Google हिन्दी: reads English text with an Indian accent (Chrome has no English (India) voice of its own). */
const indianReader = (v) => langOf(v) === "hi-in" && /google/i.test(v.name);

function score(v, lang) {
  const want = lang.toLowerCase(), l = langOf(v);
  let sc;
  if (l === want) sc = 100;
  else if (side(lang) === "en" && indianReader(v)) sc = 70;
  else if (l.slice(0, 2) === want.slice(0, 2)) sc = 40;
  else return -1;
  if (/natural|neural|online/i.test(v.name)) sc += 30;
  if (/google/i.test(v.name)) sc += 20;
  if (!v.localService) sc += 5;
  if (failed.has(v.voiceURI)) sc -= 300;
  return sc;
}

/** Every voice that can read this language, best first. */
export function voicesFor(lang) {
  return voices.map((v) => [score(v, lang), v]).filter(([sc]) => sc > -1).sort((a, b) => b[0] - a[0]).map(([, v]) => v);
}

/** The voice to read this language with: the one picked in "Mic & voice", else the best installed one. */
export function pickVoice(lang) {
  const chosen = ls.get(KEY[side(lang)]);
  if (chosen) { const v = voices.find((x) => x.voiceURI === chosen && !failed.has(x.voiceURI)); if (v) return v; }
  return voicesFor(lang)[0];
}
export const chosenVoice = (lang) => ls.get(KEY[side(lang)]);
export const chooseVoice = (lang, uri) => ls.set(KEY[side(lang)], uri || "");
/** "Microsoft Neerja Online (Natural) - English (India)" → "Neerja · English (India) · online" */
export function voiceLabel(v) {
  const name = String(v.name).replace(/^(Microsoft|Google)\s+/i, "").replace(/\s+(Online|Desktop)\b.*$/i, "").replace(/\s*\(Natural\)/i, "").replace(/\s+-\s+.*$/, "").trim();
  const where = String(v.name).match(/-\s+(.+)$/)?.[1] || v.lang;
  return [name, where, indianReader(v) ? "Indian accent" : "", online(v) ? "online" : ""].filter(Boolean).join(" · ");
}
export const isIndianVoice = (v) => !!v && (/-in$/.test(langOf(v)) || indianReader(v));

// ------------------------------------------------------------------ numbers the Indian way
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen",
  "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const ORD = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
const tens = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : ""));
/** 104939 → "one lakh four thousand nine hundred and thirty nine" (lakh and crore, as said in India) */
export function inWords(n) {
  n = Math.floor(Math.abs(Number(n)));
  if (!Number.isFinite(n)) return "";
  if (n < 100) return tens(n);
  const out = [];
  const crore = Math.floor(n / 1e7), lakh = Math.floor((n % 1e7) / 1e5), thousand = Math.floor((n % 1e5) / 1e3), hundred = Math.floor((n % 1e3) / 100), rest = n % 100;
  if (crore) out.push(inWords(crore) + " crore");
  if (lakh) out.push(tens(lakh) + " lakh");
  if (thousand) out.push(tens(thousand) + " thousand");
  if (hundred) out.push(ONES[hundred] + " hundred");
  if (rest) out.push("and " + tens(rest));
  return out.join(" ");
}
const digitByDigit = (d) => d.split("").map((c) => ONES[Number(c)]).join(" ");
function ordinal(n) {
  const w = inWords(n).split(" ");
  const last = w.pop();
  return [...w, ORD[last] || (last.endsWith("y") ? last.slice(0, -1) + "ieth" : last + "th")].join(" ");
}

/** The text as an English voice should read it: "₹1,04,939.00" → "rupees one lakh four thousand nine hundred and thirty
 *  nine", "8 x 4 ft" → "eight by four feet", "98426 12578" / "9 8 4 2 6" → digit by digit, "1st" → "first".
 *  Tamil text is left as it is (Tamil voices read numbers in Tamil). */
export function speakable(text, lang = "en-IN") {
  let t = String(text ?? "");
  if (side(lang) !== "en") return t;
  // money: "₹12,801.60" → "rupees twelve thousand eight hundred and one and sixty paise"
  t = t.replace(/(?:₹|\bRs\.?|\brupees)\s?(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.(\d{1,2}))?(?!\d)/gi, (m, int, p) => {
    const paise = p ? Number(p.padEnd(2, "0")) : 0;
    return `rupees ${inWords(Number(int.replace(/,/g, "")))}${paise ? ` and ${inWords(paise)} paise` : ""}`;
  });
  t = t.replace(/₹\s?/g, "rupees ");
  t = t.replace(/(\d)\s*[x×*]\s*(?=\d)/gi, "$1 by ").replace(/(\d)\s*(?:ft|feet)\b\.?/gi, "$1 feet").replace(/(\d)\s*(?:sq\.?\s*ft|sqft)\b\.?/gi, "$1 square feet");
  t = t.replace(/(\d)\s*(?:rft|r\.ft)\b\.?/gi, "$1 running feet").replace(/(\d)\s*(?:cft|cu\.?\s*ft)\b\.?/gi, "$1 cubic feet");
  // a mobile number in two groups ("98426 12578") or any long run of digits: one digit at a time
  t = t.replace(/\b(\d{5})\s(\d{5})\b/g, (m, a, b) => `${digitByDigit(a)}, ${digitByDigit(b)}`);
  t = t.replace(/(?<![\w.,])(\d+)(st|nd|rd|th)\b/gi, (m, d) => (Number(d) <= 100 ? ordinal(Number(d)) : m));
  t = t.replace(/(?<![\p{L}\d.,])(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d+)?(?![\p{L}\d])/gu, (m, int, dec) => {
    const plain = int.replace(/,/g, "");
    if (!int.includes(",") && (plain.length >= 6 || (plain.length > 1 && plain[0] === "0"))) return digitByDigit(plain) + (dec ? " point " + digitByDigit(dec.slice(1)) : "");
    let w = inWords(Number(plain));
    const frac = (dec || "").slice(1).replace(/0+$/, "");
    if (frac) w += " point " + digitByDigit(frac);
    return w;
  });
  return t.replace(/\s+/g, " ").trim();
}

/** A ready-to-speak utterance: the chosen / best voice, its own language, the text prepared for it. A voice that fails
 *  (an online voice with no internet) is passed over for the rest of the session, so the next sentence still speaks. */
export function utterance(text, lang, { rate = 1, pitch = 1 } = {}) {
  const v = pickVoice(lang);
  const u = new SpeechSynthesisUtterance(speakable(text, lang));
  u.lang = v?.lang || lang;
  if (v) u.voice = v;
  u.rate = rate; u.pitch = pitch;
  u.addEventListener("error", (e) => { if (v && !v.localService && !/interrupted|canceled/i.test(e.error || "")) failed.add(v.voiceURI); });
  return u;
}
