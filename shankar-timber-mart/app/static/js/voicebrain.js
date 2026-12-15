// The voice agent's understanding. Turns what the speech engine heard — English, Tamil or a mix, numbers said as
// words, pauses, "no sorry, …" corrections — into clean answers: a customer's name, mobile number, address, town,
// and the products with their size, colour, thickness and quantity. It also hears commands ("go back",
// "change the phone number", "repeat") and can pick several answers out of one long sentence.
// No screen code here, so it is tested on its own: node tests/voice_brain_test.mjs
import { hasTamil, lev, toLatin } from "./tamil.js";
import * as K from "./voicedata.js";
import * as WN from "./voicenames.js";

// ================================================================ text
const TA_NUM_CHARS = "௦௧௨௩௪௫௬௭௮௯";
/** Lower case, Tamil digits → 0-9, "18mm" → "18 mm", "98422-12578" → "98422 12578", punctuation → spaces
 *  (decimal points and "12/3" are kept). */
export function prep(text) {
  let t = String(text ?? "").normalize("NFC");
  t = t.replace(/[௦-௯]/g, (d) => String(TA_NUM_CHARS.indexOf(d)));
  t = t.replace(/(\d)\s*(″|”|")/g, "$1 inch ").replace(/(\d)\s*(′|')(?![a-wyz])/gi, "$1 ft ");
  t = t.toLowerCase().replace(/['’`´]/g, "").replace(/₹/g, " rupees ").replace(/&/g, " and ").replace(/\+/g, " ");
  t = t.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/(\d)\s*[-–]\s*(?=\d)/g, "$1 ");
  t = t.replace(/(\d)(?!(?:st|nd|rd|th)\b)(?=[a-z஀-௿])/g, "$1 ").replace(/([a-z஀-௿])(?=\d)/g, "$1 ");
  t = t.replace(/(\d)\.(?=\d)/g, "$1\u0001").replace(/(\d)\s*\/\s*(?=\d)/g, "$1\u0002");
  t = t.replace(/[^\p{L}\p{M}\p{N}\u0001\u0002\s]/gu, " ");
  t = t.replace(/\u0001/g, ".").replace(/\u0002/g, "/").replace(/\s+/g, " ").trim();
  // "ten" in an Indian accent is often written "then" / "than": a count when "sheets", "nos", "pieces" … follows
  // ("then sheets of 18 mm plywood" = 10 sheets; "plywood and then doors", "tin sheets" are left alone)
  // the same in Tamil: பத்து (10) heard as பாத்து before சீட், நம்பர், பீஸ் …
  return t.replace(/(?<!\band )\b(?:then|than|den) (?=(?:sheets|sheeps|nos|numbers?|pieces?|pcs|pc|units|sets|bundles|lengths)\b)/g, "10 ")
    .replace(/(?<=^|\s)பாத்து (?=(?:ஷீட்|சீட்|ஷீட்ஸ்|சீட்ஸ்|நம்பர்|பீஸ்|பீசு|செட்|யூனிட்)(?:\s|$))/g, "10 ");
}
const words = (t) => (t ? t.split(" ").filter(Boolean) : []);
const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : w);
const fmt = (n) => String(Math.round(Number(n) * 10000) / 10000);
const isDigits = (w) => /^\d+(\.\d+)?$/.test(w);

/** English shop words the speech engine wrote in Tamil letters → English ("பிளைவுட்" → plywood). */
export function loanify(t) {
  if (!hasTamil(t)) return t;
  let s = ` ${t} `;
  for (const [a, b] of K.TA_LOAN_PHRASES) s = s.split(` ${a} `).join(` ${b} `);
  return words(s.trim()).map((w) => K.TA_LOAN[w] ?? w).join(" ");
}

const CORRECTION = /(?:^|\s)(?:no no|no sorry|sorry sorry|sorry|i mean|i meant|correction|not that|wait wait|actually no|illa illa|illai illai|இல்ல இல்ல|இல்லை இல்லை|சாரி|ஸாரி|மன்னிக்கவும்)(?=\s|$)/g;
/** "98765 no sorry 98764 43210" → "98764 43210": what was said after the last correction (null when none). */
export function lastCorrection(p) {
  let end = -1;
  CORRECTION.lastIndex = 0;
  for (let m; (m = CORRECTION.exec(p));) end = m.index + m[0].length;
  return end >= 0 ? p.slice(end).trim() || null : null;
}

// ================================================================ numbers
const EN_DIGIT = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const EN_TEEN = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19 };
const EN_TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const EN_SCALE = { hundred: 100, thousand: 1000, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7 };
// what the engine writes for a number said alone ("to" for 2, "for" for 4) — used only where a number is expected
const MISHEARD = { to: 2, too: 2, tu: 2, for: 4, fore: 4, won: 1, ate: 8, tree: 3, free: 3, nein: 9, oh: 0, o: 0 };
const FRACTION = { "1/2": 0.5, "1/4": 0.25, "3/4": 0.75, "1/8": 0.125, "3/8": 0.375, "5/8": 0.625, "7/8": 0.875 };

// Tamil: every way a number up to 99 is written, including joined forms (இருபத்தைந்து = 25)
const VOWEL_SIGN = { "அ": "", "ஆ": "ா", "இ": "ி", "ஈ": "ீ", "உ": "ு", "ஊ": "ூ", "எ": "ெ", "ஏ": "ே", "ஐ": "ை", "ஒ": "ொ", "ஓ": "ோ", "ஔ": "ௌ" };
const SIGN_VOWEL = Object.fromEntries(Object.entries(VOWEL_SIGN).filter(([, s]) => s).map(([v, s]) => [s, v]));
const dropU = (w) => (/[ுி]$/.test(w) ? w.slice(0, -1) : w);
const fuse = (stem, w) => (w[0] in VOWEL_SIGN ? dropU(stem) + VOWEL_SIGN[w[0]] + w.slice(1) : stem + w);
const TA_NUM = new Map(Object.entries(K.TA_WORD_NUMBERS));
const TA_STEM = new Map();
for (const [v, forms] of Object.entries(K.TA_UNITS)) for (const f of forms) TA_NUM.set(f, +v);
for (const [t, stems] of Object.entries(K.TA_TENS_STEMS)) {
  for (const s of stems) {
    TA_STEM.set(s, +t);
    for (const [u, forms] of Object.entries(K.TA_UNITS)) for (const f of forms) { TA_NUM.set(fuse(s, f), +t + +u); TA_NUM.set(s + f, +t + +u); }
  }
}
for (const [h, stems] of Object.entries(K.TA_HUNDRED_STEMS)) for (const s of stems) TA_STEM.set(s, +h);

/** "எட்ட" (a number word without its last vowel) → 8 */
function taSmall(base) {
  for (const end of ["ு", "ி", ""]) { const v = TA_NUM.get(base + end); if (v != null && v < 100) return v; }
  return null;
}
/** One Tamil word → { v, after: ["ft"|"x"], stem, quarterNext } or null. எட்டுக்கு → 8 "x", எட்டடி → 8 "ft", ஏழரை → 7.5 */
function taNumber(tok) {
  if (!hasTamil(tok)) return null;
  let w = tok;
  const after = [];
  if (w.length > 4 && w.endsWith("க்கு")) { w = w.slice(0, -4); after.push("x"); }
  if (TA_NUM.has(w)) return { v: TA_NUM.get(w), after };
  if (TA_STEM.has(w)) return { v: TA_STEM.get(w), stem: true, after };
  if (w.length > 2 && w.endsWith("டி")) { const n = taSmall(w.slice(0, -2)); if (n != null) return { v: n, after: ["ft", ...after] }; }
  if (w.length > 2 && w.endsWith("ரை")) { const n = taSmall(w.slice(0, -2)); if (n != null) return { v: n + 0.5, after }; }
  for (const [suf, add] of [["முக்கால்", 0.75], ["கால்", 0.25]]) {
    if (w.endsWith("ே" + suf)) { const n = taSmall(w.slice(0, -suf.length - 1)); if (n != null) return { v: n + add, after }; }
  }
  if (w.endsWith("ே") && w.length > 1) { const n = taSmall(w.slice(0, -1)); if (n != null) return { v: n, quarterNext: true, after }; }
  for (const [s, h] of TA_STEM) {
    if (h < 100) continue;
    for (const base of [s, dropU(s)]) {
      if (w.length > base.length && w.startsWith(base)) {
        let rest = w.slice(base.length);
        if (rest[0] in SIGN_VOWEL) rest = SIGN_VOWEL[rest[0]] + rest.slice(1);
        const r = TA_NUM.get(rest);
        if (r != null && r < 100) return { v: h + r, after };
      }
    }
  }
  return null;
}

function wordNum(w) {
  if (w in EN_DIGIT) return { v: EN_DIGIT[w], kind: "small" };
  if (w in EN_TEEN) return { v: EN_TEEN[w], kind: "small" };
  if (w in EN_TENS) return { v: EN_TENS[w], kind: "tens" };
  if (w in EN_SCALE) return { v: EN_SCALE[w], kind: "scale" };
  if (w in K.TANGLISH_NUMBERS && w !== "arai") {
    const v = K.TANGLISH_NUMBERS[w];
    return { v, kind: v >= 1000 ? "scale" : v >= 100 ? "round" : v >= 20 && v % 10 === 0 ? "tens" : "small" };
  }
  const ta = taNumber(w);
  if (ta) return { ...ta, kind: ta.stem ? "stem" : ta.v === 1000 ? "scale" : "round" };
  return null;
}
// can v be added to the number said so far? twenty + five, a hundred + twenty, a hundred and twenty + one, a thousand + five hundred
function canAdd(cur, v) {
  if (v === 0) return false; // "forty zero" is 40 then 0 (two digits more), never just 40
  if (v < 10) return cur >= 20 && cur % 10 === 0 && (cur % 100 >= 20 || (cur % 100 === 0 && cur >= 100));
  if (v < 100) return cur >= 100 && cur % 100 === 0;
  if (v < 1000) return cur >= 1000 && cur % 1000 === 0;
  return false;
}

function readFraction(t, j) {
  let k = j;
  if (t[k] === "and") k++;
  if (t[k] === "a") k++;
  if (t[k] === "half" || t[k] === "அரை") return { v: 0.5, next: k + 1 };
  if (t[k] === "quarter" || t[k] === "கால்") return { v: 0.25, next: k + 1 };
  if (t[k] === "முக்கால்") return { v: 0.75, next: k + 1 };
  if (t[k] === "three" && /^(quarters?|fourths?)$/.test(t[k + 1] || "")) return { v: 0.75, next: k + 2 };
  if (FRACTION[t[k]] != null && k === j) return { v: FRACTION[t[k]], next: k + 1 };
  return null;
}
function readDecimals(t, k) {
  let digits = "";
  while (k < t.length) {
    const w = t[k];
    if (/^\d+$/.test(w)) digits += w;
    else if (w in EN_DIGIT) digits += EN_DIGIT[w];
    else if ((w === "oh" || w === "o") && digits) digits += "0";
    else break;
    k++;
  }
  return digits ? { digits, next: k } : null;
}

/** Reads a number starting at t[i] → { out: [tokens], next } or null. */
function readNumber(t, i, mode, ok) {
  const w = t[i];
  if ((w === "double" || w === "triple") && i + 1 < t.length) {
    const n = t[i + 1];
    let d = /^\d+$/.test(n) ? n : n in EN_DIGIT ? String(EN_DIGIT[n]) : (n === "oh" || n === "o") ? "0" : null;
    if (d == null) { const ta = taNumber(n); if (ta && ta.v < 10 && !ta.after.length) d = String(ta.v); }
    if (d != null) return { out: [d[0].repeat(w === "double" ? 2 : 3) + d.slice(1)], next: i + 2 };
  }
  if (w === "half" && (t[i + 1] === "dozen" || (t[i + 1] === "a" && t[i + 2] === "dozen"))) return { out: ["6"], next: t[i + 1] === "a" ? i + 3 : i + 2 };
  if ((w === "dozen" || w === "டஜன்") && mode !== "phone" && mode !== "address") return { out: ["12"], next: i + 1 };
  if (isDigits(w)) {
    if (mode === "phone") return { out: [w], next: i + 1 };
    let v = Number(w), j = i + 1, str = w;
    if ((t[j] === "point" || t[j] === "dot") && !w.includes(".")) {
      const dec = readDecimals(t, j + 1);
      if (dec) { str = `${w}.${dec.digits}`; v = Number(str); j = dec.next; }
    }
    if (t[j] in EN_SCALE) {
      v *= EN_SCALE[t[j]]; j++;
      const more = readNumber(t, j, mode, ok);
      if (more && Number(more.out[0]) < v && !more.out.slice(1).length) { v += Number(more.out[0]); j = more.next; }
      str = fmt(v);
    }
    if (t[j] === "dozen") { v *= 12; j++; str = fmt(v); }
    if (mode !== "address") { const fr = readFraction(t, j); if (fr) { v += fr.v; j = fr.next; str = fmt(v); } }
    return { out: [str], next: j };
  }
  if (FRACTION[w] != null && mode === "size") return { out: [fmt(FRACTION[w])], next: i + 1 };
  if ((w === "point" || w === "dot") && mode !== "phone" && mode !== "address") {
    const dec = readDecimals(t, i + 1);
    if (dec) return { out: [fmt(Number("0." + dec.digits))], next: dec.next };
  }
  if (w in MISHEARD && ok(i)) return { out: [String(MISHEARD[w])], next: i + 1 };
  if ((w === "half" || w === "quarter" || w === "அரை" || w === "முக்கால்") && mode === "size") {
    return { out: [fmt(w === "half" || w === "அரை" ? 0.5 : w === "quarter" ? 0.25 : 0.75)], next: i + 1 };
  }
  if (w === "three" && /^(quarters?|fourths?)$/.test(t[i + 1] || "") && mode === "size") return { out: ["0.75"], next: i + 2 };
  let total = 0, cur = 0, used = false, j = i, after = [];
  while (j < t.length) {
    const x = t[j];
    if (x === "a" && !used && (t[j + 1] in EN_SCALE || t[j + 1] === "dozen")) { cur = 1; used = true; j++; continue; }
    if (x === "and" && used && j + 1 < t.length) {
      const n2 = wordNum(t[j + 1]);
      if (n2 && n2.kind !== "scale" && canAdd(cur, n2.v)) { j++; continue; }
    }
    if (used && mode !== "phone") {
      if ((x === "point" || x === "dot") && Number.isInteger(cur)) {
        const dec = readDecimals(t, j + 1);
        if (dec) { cur = Number(`${cur}.${dec.digits}`); j = dec.next; break; }
      }
      const fr = mode !== "address" && readFraction(t, j);
      if (fr) { cur += fr.v; j = fr.next; break; }
      if (x === "dozen") { cur = (cur || 1) * 12; j++; continue; }
    }
    const n = wordNum(x);
    if (!n) break;
    if (n.kind === "scale") {
      if (mode === "phone" && !used) break;
      if (n.v === 100) cur = (cur || 1) * 100;
      else { total += (cur || 1) * n.v; cur = 0; }
    } else if (!used) cur = n.v;
    else if (canAdd(cur, n.v)) cur += n.v;
    else break;
    used = true;
    j++;
    if (n.after && n.after.length) { after = n.after; break; }
    if (n.quarterNext) {
      if (t[j] === "கால்") { cur += 0.25; j++; } else if (t[j] === "முக்கால்") { cur += 0.75; j++; }
      break;
    }
  }
  if (!used) return null;
  return { out: [fmt(total + cur), ...after], next: j };
}

const numberish = (w) => w != null && (isDigits(w) || w in EN_DIGIT || w in EN_TEEN || w in EN_TENS || w === "double" || w === "triple"
  || !!taNumber(w));
/** Number words → digits. mode: "phone" (digit by digit, "double five"), "qty", "size" (fractions), "address". */
export function numberize(text, mode = "") {
  const t = words(text);
  const ok = (i) => {
    if (mode === "phone") {
      // a sound-alike ("ate won to to", "oh oh") is a digit inside a run of number words that has a real number,
      // or a run of three or more of them
      const nw = (w) => w != null && (numberish(w) || Object.hasOwn(MISHEARD, w));
      let a = i, b = i;
      while (nw(t[a - 1])) a--;
      while (nw(t[b + 1])) b++;
      const run = t.slice(a, b + 1);
      return run.some(numberish) || run.length >= 3 || (t[i] !== "o" && t[i] !== "oh" && t.length === 1);
    }
    if (mode === "qty") return t.length === 1 || (t.length === 2 && K.QTY_UNITS.includes(t[1]));
    return false;
  };
  const out = [];
  for (let i = 0; i < t.length;) {
    const r = readNumber(t, i, mode, ok);
    if (r) { out.push(...r.out); i = r.next; } else { out.push(t[i]); i++; }
  }
  return out.join(" ");
}
/** Every number said, in order: "twenty five sheets" → [25] */
export const numbersIn = (text, mode = "qty") => words(numberize(loanify(prep(text)), mode)).filter(isDigits).map(Number);
export const numberFrom = (text) => numbersIn(text)[0] ?? null;

// ================================================================ mobile number
const isMobile = (d) => /^[6-9]\d{9}$/.test(d);
function normMobile(d) {
  if (d.length === 12 && d.startsWith("91")) return d.slice(2);
  if (d.length === 13 && d.startsWith("091")) return d.slice(3);
  if (d.length === 11 && d.startsWith("0")) return d.slice(1);
  return d;
}
export const spacedDigits = (d) => String(d).replace(/(\d{5})(?=\d)/, "$1 ");
// How the engine writes a digit said on its own: English digits in Tamil letters (Tamil chosen) and English
// sound-alikes. Used for the mobile number only, where every word is meant to be a digit.
const PHONE_WORDS = {
  "ஜீரோ": "zero", "ஜிரோ": "zero", "சீரோ": "zero", "ஸீரோ": "zero", "ஜீரோ்": "zero", "ஜீரோவ்": "zero", "ஓ": "oh",
  "ஒன்": "one", "வன்": "one", "வண்": "one", "டூ": "two", "டு": "two", "ட்டூ": "two", "த்ரீ": "three", "திரீ": "three",
  "ட்ரீ": "three", "த்ரி": "three", "ஃபோர்": "four", "போர்": "four", "ஃபோரு": "four", "ஃபைவ்": "five", "பைவ்": "five",
  "ஃபைவு": "five", "பைவு": "five", "சிக்ஸ்": "six", "சிக்ஸ": "six", "சிக்ஸு": "six", "சிக்ஸ்ஸ்": "six", "செவன்": "seven",
  "செவென்": "seven", "செவ்வன்": "seven", "சேவன்": "seven", "எய்ட்": "eight", "எயிட்": "eight", "எய்ட்டு": "eight",
  "எயிட்டு": "eight", "ஏட்": "eight", "ஏய்ட்": "eight", "நைன்": "nine", "நயன்": "nine", "நைனு": "nine", "நைண்": "nine",
  "டபுள்": "double", "டபிள்": "double", "டபுல்": "double", "டபுள": "double", "ட்ரிபிள்": "triple", "டிரிபிள்": "triple",
  "ட்ரிப்பிள்": "triple", "திரிபிள்": "triple",
  wan: "one", nain: "nine", nyne: "nine", niner: "nine", sicks: "six", siks: "six", fiv: "five", fife: "five", ait: "eight",
  eit: "eight", zeero: "zero", ziro: "zero", jero: "zero", jiro: "zero", ziro0: "zero", sevan: "seven", sevun: "seven",
  dabble: "double", dubble: "double", doubel: "double", duble: "double", tripple: "triple", tripel: "triple",
};
// Tamil and Tanglish: every common spoken / written form of a digit, 10-19, the tens (alone: இருபது, and before a
// digit: இருபத்தி) and "double" — read as the English word so one set of rules counts the digits in both languages.
const PHONE_TA = {
  zero: "பூஜ்ஜியம் பூஜ்யம் பூஜியம் பூஜ்ஜியமு சைபர் சைஃபர் சைப்பர் சுழியம் சுழி சுன்னம் சூன்யம் சூனியம் poojyam pujyam poojiyam poojjiyam saibar saifer saipar sunnam suzhiyam suzhi sooniyam",
  one: "ஒன்று ஒன்னு ஒண்ணு ஒன்ணு ஒன்ற onnu onu onru ondru oonu",
  two: "இரண்டு ரெண்டு இரெண்டு ரண்டு ரெண்ட் ரெண்ட rendu irandu randu irendu rendhu irendu",
  three: "மூன்று மூணு மூனு மூண்ணு மூண்டு moonu munu moonru mundru moonnu moondru",
  four: "நான்கு நாலு நாழு நாளு நான்க naalu nalu naangu nangu naalu naanku",
  five: "ஐந்து அஞ்சு அஞ்ச் அஞ்சி ஐஞ்சு ஐந்த anju ainthu aindhu anchu anji ainju ainju",
  six: "ஆறு ஆரு aaru aru aaroo",
  seven: "ஏழு ஏலு எழு ஏளு ஏழ ezhu elu yelu ezu yezhu aezhu ezhu",
  eight: "எட்டு யெட்டு எட்ட ettu yettu etu ettoo",
  nine: "ஒன்பது ஒம்பது ஒன்பத்து ஒம்போது ஒன்பத ஒம்பத்து onbathu ombodhu onbadhu ombadhu ombathu onbadu ombothu onbadhu",
  ten: "பத்து pathu padhu paththu",
  eleven: "பதினொன்று பதினொண்ணு பதினொன்னு பதினொன்ணு pathinonnu padhinonnu pathinonru",
  twelve: "பன்னிரண்டு பன்னெண்டு பன்னிரெண்டு பன்னண்டு pannendu pannirendu pannirandu pannandu",
  thirteen: "பதிமூன்று பதிமூணு பதின்மூன்று pathimoonu padhimoonu pathimoonru",
  fourteen: "பதினான்கு பதினாலு pathinaalu padhinaalu pathinaangu",
  fifteen: "பதினைந்து பதினஞ்சு pathinanju padhinanju pathinainthu",
  sixteen: "பதினாறு pathinaaru padhinaaru",
  seventeen: "பதினேழு பதினேலு pathinezhu padhinezhu pathinelu",
  eighteen: "பதினெட்டு pathinettu padhinettu",
  nineteen: "பத்தொன்பது பத்தொம்பது pathombadhu paththonbathu pathonbathu",
  twenty: "இருபது இருவது இருபத்தி இருபத்து இருவத்தி irubathu irupathu iruvathu irubathi irupathi iruvathi",
  thirty: "முப்பது முப்பத்தி முப்பத்து muppathu muppadhu muppathi",
  forty: "நாற்பது நாப்பது நாற்பத்தி நாப்பத்தி நாற்பத்து நாப்பத்து naapathu narpathu naarpathu naapathi narpathi naarpathi",
  fifty: "ஐம்பது அம்பது ஐம்பத்தி அம்பத்தி ஐம்பத்து அம்பத்து aimbathu ambathu aimbathi ambathi",
  sixty: "அறுபது அறுபத்தி அறுபத்து arubathu arupathu arubathi arupathi",
  seventy: "எழுபது எழுபத்தி எழுபத்து ezhubathu elupathu ezhubathi elubathi elupathi",
  eighty: "எண்பது எம்பது எண்பத்தி எம்பத்தி எண்பத்து எம்பத்து enbathu embathu enbathi embathi",
  ninety: "தொண்ணூறு தொண்ணூத்தி தொண்ணூற்றி தொண்ணூற்று தொண்ணுத்தி தொண்ணூறு thonnooru thonooru thonnoothi thonnootri thonnuthi thonnoorthi",
  double: "ரெட்டை இரட்டை ரெண்டை rettai irattai rendai",
};
// the full form of a tens word (முப்பது, muppathu) is 30 on its own; only the joining form (முப்பத்தி) takes the next digit
const TA_TENS_FULL = /(?:பது|வது|ணூறு|thu|dhu|ooru)$/;
for (const [en, forms] of Object.entries(PHONE_TA)) {
  for (const f of forms.split(" ")) {
    if (!f || Object.hasOwn(PHONE_WORDS, f)) continue;
    PHONE_WORDS[f] = Object.hasOwn(EN_TENS, en) && TA_TENS_FULL.test(f) ? `${en} zz` : en;
  }
}
const phoneWords = (p) => words(p).map((w) => (Object.hasOwn(PHONE_WORDS, w) ? PHONE_WORDS[w] : w)).join(" ");
/** All the digits said, in order ("nine eight double four …" → "98844…"). */
export function phoneDigits(text) {
  const p = loanify(phoneWords(prep(text)));
  let d = words(numberize(p, "phone")).filter((w) => /^\d+$/.test(w)).join("");
  if (d.length >= 20 && d.length % 2 === 0 && d.slice(0, d.length / 2) === d.slice(d.length / 2)) d = d.slice(0, d.length / 2);
  return d;
}
/** "ninety nine" may be 99 or 9-0-9, and "irupathu onnu" 21 or 20-1. When the number does not come out as a mobile
 *  number, read such pairs the other way (fewest changes first) and keep the first reading that makes one. */
const DIGIT_WORD = /^(one|two|three|four|five|six|seven|eight|nine|[1-9])$/;
function splitPairs(p, full) {
  const t = words(phoneWords(p));
  const at = []; // tens word followed by a digit: joined (no "zz" between) or kept apart ("zz")
  t.forEach((w, i) => {
    if (!Object.hasOwn(EN_TENS, w)) return;
    if (DIGIT_WORD.test(t[i + 1] || "")) at.push([i, false]);
    else if (t[i + 1] === "zz" && DIGIT_WORD.test(t[i + 2] || "")) at.push([i, true]);
  });
  if (!at.length || at.length > 8) return null;
  const subsets = [];
  for (let m = 1; m < 1 << at.length; m++) subsets.push(m);
  subsets.sort((a, b) => bitCount(a) - bitCount(b) || b - a); // ties: the later pair ("… ninety, nine")
  for (const m of subsets) {
    const flip = new Map(at.filter((_, k) => m & (1 << k)));
    const out = [];
    t.forEach((w, i) => {
      if (w === "zz" && flip.get(i - 1) === true) return; // join "irupathu onnu" → 21
      out.push(w);
      if (flip.get(i) === false) out.push("zz"); // part "ninety nine" → 90 9
    });
    const ok = full(phoneDigits(out.join(" ")));
    if (ok) return ok;
  }
  return null;
}
const bitCount = (m) => m.toString(2).replace(/0/g, "").length;
/** → { value } | { partial: "98765", error } (more digits still to come) | { error }.
 *  partial: digits heard in the last try, joined with this one ("98765" … "43210"). */
export function parsePhone(text, { partial = "" } = {}) {
  const p = prep(text);
  const corr = lastCorrection(p);
  const src = corr && phoneDigits(corr).length >= 6 ? corr : p;
  let d = normMobile(phoneDigits(src));
  const full = (x) => (isMobile(normMobile(x)) ? normMobile(x) : partial && isMobile(normMobile(partial + x)) ? normMobile(partial + x) : null);
  if (!full(d)) { const alt = splitPairs(src, full); if (alt) d = alt; }
  if (partial && !isMobile(d)) {
    const joined = normMobile(partial + d);
    if (isMobile(joined) || joined.length < 10) d = joined;
  }
  if (isMobile(d)) return { value: d };
  if (!d.length) return { error: "I could not hear a number. Please say the 10-digit mobile number" };
  if (d.length < 10) return { partial: d, error: `I have ${d.length} digits so far (${d}). Please say the rest` };
  if (d.length === 10) return { error: `${spacedDigits(d)} is not a mobile number. A mobile number starts with 6, 7, 8 or 9` };
  return { error: `I heard ${d.length} digits (${d}). A mobile number has 10 digits` };
}

// ================================================================ sounds (names, places)
/** How a word sounds, spelling differences removed: "Gokul" / "Kogul" / "கோகுல்" → "kokul". */
export function phonKey(w, { cluster = true } = {}) {
  let s = String(w || "").toLowerCase();
  if (hasTamil(s)) s = toLatin(s).toLowerCase();
  s = s.replace(/[^a-z]/g, "");
  if (!s) return "";
  if (cluster) s = s.replace(/^([ptksvjgbd]h?)i(?=r[aeiou])/, "$1"); // Tamil adds a short vowel to a starting cluster: Pirakash = Prakash
  s = s.replace(/chr/g, "kr").replace(/(?:au|ou|ow)(?=[^aeiou]|$)/g, "o").replace(/y$/, "i") // Christopher, Sourav/Saurav, Reddy/Retti
    .replace(/^is(?=[tkp])/, "s"); // இஸ்டீபன் → Stephen
  s = s.replace(/ksh/g, "ks").replace(/x/g, "ks").replace(/ch/g, "s").replace(/sh/g, "s").replace(/zh/g, "l").replace(/ph/g, "p")
    .replace(/([tdkgbj])h/g, "$1").replace(/(?<=.)h(?![^aeiou])/g, "")
    .replace(/c(?=[eiy])/g, "s").replace(/[cq]/g, "k").replace(/g/g, "k").replace(/d/g, "t").replace(/b/g, "p").replace(/w/g, "v")
    .replace(/f/g, "p").replace(/z/g, "s").replace(/aa+/g, "a").replace(/ee+|ii+/g, "i").replace(/oo+|uu+/g, "u").replace(/ore$/, "ur")
    .replace(/(?<=[aeiou])y(?=[aeiou])/g, "")
    .replace(/^([kp])rus/, "$1ris").replace(/(?<=u)v(?=[aeiou])/g, "")
    .replace(/(?<=n)ti(?=r[aeiou])/g, "t").replace(/ntr/g, "nr") // ராகவேந்திரா = Raghavendra
    .replace(/nj+/g, "ns").replace(/tsu/g, "ks").replace(/ts(?=[mn])/g, "ks"); // Nedunchezhiyan / Vincent, லட்சுமி = Lakshmi // கிருஷ்ணன் = Krishnan // Tamil adds a vowel to a starting cluster: Pirakash = Prakash, Siridhar = Sridhar
  return s.replace(/(.)\1+/g, "$1");
}
/** Names by sound. An entry "Lakshmi/Latsumi" also finds Lakshmi when "Latsumi" is heard. */
function soundIndex(entries) {
  const exact = new Map(), byFirst = new Map(), has = new Set();
  for (const entry of entries) {
    const [canon, ...aliases] = String(entry).split("/");
    has.add(canon.toLowerCase());
    for (const a of [canon, ...aliases]) {
      // Tamil letters: Z is written ஜ (ஜுபைர் = Zubair) and an H between vowels க (மகேஷ் = Mahesh, ராகுல் = Rahul)
      // ஷாஜகான் = Shahjahan: the h before a consonant is not written, the one between vowels is க
      const forms = [a, a.replace(/z/gi, "j"), a.replace(/(?<=[aeiou])h(?=[aeiou])/gi, "g"),
        a.replace(/(?<=[aeiou])h(?=[aeiou])/gi, "g").replace(/(?<=[aeiou])h(?![aeiou])/gi, "")];
      for (const k of new Set([...forms.map((f) => phonKey(f)), phonKey(a, { cluster: false })])) {
        if (k.length < 2) continue;
        if (!exact.has(k)) exact.set(k, canon);
        (byFirst.get(k[0]) || byFirst.set(k[0], []).get(k[0])).push([k, canon]);
      }
    }
  }
  return { exact, byFirst, has };
}
const skeleton = (k) => k.replace(/[aeiou]/g, "").replace(/(.)\1+/g, "$1");
function soundLookup(ix, word, { fuzzy = true } = {}) {
  const k = phonKey(word);
  if (k.length < 2) return null;
  if (ix.exact.has(k)) return ix.exact.get(k);
  const k2 = phonKey(word, { cluster: false }); // a name that really starts "Siri…" / "Kiru…"
  if (ix.exact.has(k2)) return ix.exact.get(k2);
  if (!fuzzy) return null;
  const max = k.length <= 4 ? 0 : k.length <= 8 ? 1 : 2;
  if (!max) return null;
  // only the vowels may differ (ஜெகதீஷ் Jegadeesh = Jagadeesh): a different consonant is a different name
  const sk = skeleton(k);
  let best = null, bestK = "", bestD = max + 1, tie = false;
  for (const [ck, n] of ix.byFirst.get(k[0]) || []) {
    if (Math.abs(ck.length - k.length) > max || skeleton(ck) !== sk) continue;
    const d = lev(k, ck, max);
    if (d < bestD) { best = n; bestK = ck; bestD = d; tie = false; }
    else if (d === bestD && n !== best && ck !== bestK) tie = true; // two spellings of one sound are not a tie
  }
  return best && !tie && bestD <= max ? best : null;
}
const NAME_IX = soundIndex([...K.NAMES, ...WN.ALL]);
const extraIx = new WeakMap();
function knownIx(list) {
  if (!Array.isArray(list) || !list.length) return null;
  if (!extraIx.has(list)) extraIx.set(list, soundIndex([...new Set(list.flatMap((n) => words(prep(n)).filter((w) => /^[a-z]{2,}$/.test(w)).map(cap)))]));
  return extraIx.get(list);
}

/** Words to hand the speech engine as likely answers (where the browser supports it). */
export const HINT_NAMES = [...new Set(K.NAMES.map((n) => n.split("/")[0]))];
export const HINT_PLACES = [...new Set(K.PLACES.map((l) => l.split("|")[0].trim()))];

// ================================================================ customer's name
const NAME_LEAD = [
  /^(?:ok|okay|so|yes|yeah|hello|hi|hey|right|well|sari|seri|சரி|ஓகே|ஆமா|ok so)\s+/,
  /^(?:(?:the|his|her|their|my|our|your)\s+)?(?:customers?|clients?|party|partys|buyers?)\s*(?:full\s+)?(?:name\s*)?(?:is|was)?\s+/,
  /^(?:(?:the|his|her|their|my|our|your)\s+)?(?:full\s+)?name\s*(?:is|was|of the customer is)?\s+/,
  /^(?:i am|im|this is|it is|its|he is|she is|hes|shes|call (?:him|her|me)|speaking)\s+/,
  /^(?:(?:என்|எனது|என்னோட|அவர்|அவரு|அவங்க|அவரோட|அவங்களோட|இவர்|இவங்க|இவரோட|கஸ்டமர்|வாடிக்கையாளர்|வாடிக்கையாளரின்|customer)\s+)?(?:பெயர்|பேரு|பேர்|நேம்)\s*(?:என்பது|வந்து|இது)?\s+/,
  /^(?:நான்|இவர்|இவங்க|அவர்|இது)\s+/,
];
const NAME_TRAIL = [
  /\s+(?:is (?:the|his|her|my) name|is the customer|here|speaking)$/,
  /\s*(?:னு|ன்னு|என்று|என|அப்படின்னு)?\s*(?:பெயர்|பேரு|பேர்)(?:\s+(?:சொல்லுவாங்க|சொல்லுங்க|வச்சுக்கோங்க|போடுங்க))?$/,
  /\s+(?:தான்|ங்க)$/,
];
const stripAll = (t, list) => { let prev; do { prev = t; for (const re of list) t = t.replace(re, "").trim(); } while (t !== prev); return t; };
const trimWords = (toks, set) => { while (toks.length && set.has(toks[0])) toks.shift(); while (toks.length && set.has(toks[toks.length - 1])) toks.pop(); return toks; };

/** "my name is Ravi Kumar" / "என் பெயர் கோகுல் ஆனந்த்" / "R Ravi" → { value: "Gokul Anand" } or { error } for a sentence. */
/** How a name not in the list is usually spelt in English: ஜிதின் Jithin (not Jidhin), அங்கித் Ankit, மஞ்சுநாத் Manjunath,
 *  வெற்றிவேல் Vetrivel, விராட் Virat, அனூப் Anoop. */
function nameSpelling(s) {
  return s.replace(/ngg(?=[aeiou])/g, "ng").replace(/ngg/g, "nk").replace(/njj/g, "nj").replace(/rr/g, "tr")
    .replace(/ndhir(?=[aeiou])/g, "ndr").replace(/nr/g, "ndr").replace(/iga$/, "ika").replace(/gsh/g, "ksh").replace(/mj/g, "ms")
    .replace(/(?<=[aeiou])dh([ai])$/, "th$1").replace(/dh(?![aeiou])/g, "th").replace(/ndh$/, "nd").replace(/(?<=[aeiour])d$/, "t").replace(/(?<=[aeiou])b$/, "p");
}

export function parseName(text, { known = [], typed = false } = {}) {
  const caps = new Set((String(text || "").match(/\b[A-Z]{2,}\b/g) || []).map((w) => w.toLowerCase())); // "ABC Traders"
  let p = prep(text);
  const corr = lastCorrection(p);
  if (corr) p = corr;
  p = stripAll(p, NAME_LEAD);
  p = stripAll(p, NAME_TRAIL);
  p = p.replace(/\s+(?:from|of)\s+.+$/, "");
  let toks = words(p).filter((w) => !/^\d+$/.test(w));
  const fromAt = toks.findIndex((w, k) => k > 0 && /(?:லிருந்து|இருந்து|ருந்து)$/.test(w));
  if (fromAt > 0) toks = toks.slice(0, fromAt);
  if (toks.length >= 2) { // "Ravi Kumar Madurai": a known town at the end (not a name like Palani)
    const last = toks[toks.length - 1];
    const pl = findPlace([last], { fuzzy: false });
    if (pl && !NAME_IX.has.has(last) && !soundLookup(NAME_IX, last, { fuzzy: false })) toks = toks.slice(0, -1);
  }
  // "Anna Durai" is one name (Annadurai), not "anna" (brother) + Durai
  if (toks.length >= 2 && K.HONORIFICS.has(toks[0]) && soundLookup(NAME_IX, toks[0] + toks[1], { fuzzy: false })) toks.splice(0, 2, toks[0] + toks[1]);
  const before = toks.slice();
  toks = trimWords(trimWords(toks, K.FILLERS), K.HONORIFICS);
  if (!toks.length && before.length === 1 && !K.FILLERS.has(before[0])) toks = before; // "Anna" on its own is the name
  const alsoName = (w) => toks.length === 1 && NAME_IX.exact.has(phonKey(hasTamil(w) ? toLatin(w) : w)); // அஞ்சு (Anju) said alone
  const numberWords = toks.filter((w) => (w in EN_DIGIT || w in EN_TEEN || w in EN_TENS || TA_NUM.has(w)) && !alsoName(w)).length;
  if (toks.length && (numberWords >= 2 || numberWords === toks.length)) return { error: "That sounded like a number. Please say the customer's name" };
  const notName = toks.filter((w) => K.SENTENCE_WORDS.has(w)).length + numberWords; // "one second please", "wait a minute"
  if (toks.length >= 2 && notName >= 2) return { error: "That sounded like a sentence. Please say only the customer's name", sentence: true };
  if (toks.length && toks.every((w) => K.SENTENCE_WORDS.has(w)) && !alsoName(toks[0])) return { error: "That sounded like a sentence. Please say only the customer's name", sentence: true };
  if (toks.length && hasTamil(toks[toks.length - 1])) toks[toks.length - 1] = toks[toks.length - 1].replace(/(?:ன்னு|னு|தான்)$/, "");
  toks = toks.filter(Boolean);
  if (!toks.length) return { error: "Please say the customer's name" };
  const business = toks.some((w) => K.BUSINESS_WORDS.includes(w));
  const said = toks.filter((w) => K.SENTENCE_WORDS.has(w) && !(business && (w === "and" || w === "of")));
  if (said.length >= 2 || (said.length && toks.length >= 3 && said.length / toks.length >= 0.34) || toks.length > (business ? 9 : 6)) {
    return { error: "That sounded like a sentence. Please say only the customer's name", sentence: true };
  }
  const shop = knownIx(known);
  const fix = (w, fuzzy) => (shop && soundLookup(shop, w, { fuzzy })) || soundLookup(NAME_IX, w, { fuzzy });
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    const w = toks[k];
    if (K.LETTER_NAMES[w]) { out.push(K.LETTER_NAMES[w] + "."); continue; }
    if (/^[a-z]$/.test(w)) { out.push(w.toUpperCase() + "."); continue; }
    if (w === "and" && business) { out.push("&"); continue; }
    if (hasTamil(w)) { const lat = toLatin(w); out.push(fix(lat, true) || cap(nameSpelling(lat.toLowerCase()))); continue; }
    if (!typed) {
      // "sent hill" → Senthil: two words that are not names but together sound like one
      const nx = toks[k + 1];
      if (nx && /^[a-z]{2,}$/.test(nx) && !(NAME_IX.has.has(w) && NAME_IX.has.has(nx))) {
        const joined = fix(w + nx, false);
        if (joined) { out.push(joined); k++; continue; }
      }
      out.push(NAME_IX.has.has(w) ? cap(w) : caps.has(w) ? w.toUpperCase() : fix(w, false) || cap(w));
    } else out.push(caps.has(w) && !NAME_IX.has.has(w) ? w.toUpperCase() : cap(w));
  }
  const value = out.join(" ").replace(/\s+/g, " ").trim();
  if (value.replace(/[^\p{L}]/gu, "").length < 2) return { error: "The name is too short" };
  return { value: value.slice(0, 120) };
}

// ================================================================ places
const squash = (s) => prep(s).replace(/\s+/g, "");
const PLACE_ALIAS = new Map();
const PLACE_KEYS = [];
for (const line of K.PLACES) {
  const parts = line.split("|").map((x) => x.trim()).filter(Boolean);
  const parent = (parts.find((x) => x.startsWith("@")) || "").slice(1);
  const names = parts.filter((x) => !x.startsWith("@"));
  for (const a of names) {
    const place = { name: names[0], parent };
    if (!PLACE_ALIAS.has(squash(a))) PLACE_ALIAS.set(squash(a), place);
    const k = phonKey(a);
    if (k.length >= 3) PLACE_KEYS.push([k, place]);
  }
}
// Tamil endings on a place name: மதுரையிலிருந்து, திருப்பூரில், சேலத்துல, கோவைக்கு
const TA_PLACE_ENDS = [["யிலிருந்து", ""], ["யிலேருந்து", ""], ["யில்", ""], ["யிலே", ""], ["யில", ""], ["க்கு", ""], ["லிருந்து", ""],
  ["ிலிருந்து", "்"], ["ிலேருந்து", "்"], ["ில்", "்"], ["ிலே", "்"], ["ில", "்"], ["ுக்கு", "்"], ["ுல", "்"], ["ுலே", "்"],
  ["த்திலிருந்து", "ம்"], ["த்துலருந்து", "ம்"], ["த்துல", "ம்"], ["த்தில்", "ம்"], ["த்துக்கு", "ம்"], ["ட்டுல", "டு"], ["ட்டில்", "டு"],
  ["ட்டுக்கு", "டு"], ["ட்டிலிருந்து", "டு"]];
function taPlaceForms(w) {
  const out = [w];
  if (hasTamil(w)) for (const [end, add] of TA_PLACE_ENDS) if (w.length > end.length + 1 && w.endsWith(end)) out.push(w.slice(0, -end.length) + add);
  return out;
}
/** The best known place in a run of words: { name, parent, start, end } (end exclusive) or null. */
export function findPlace(toks, { known = [], fuzzy = true, from = 0 } = {}) {
  const knownMap = new Map((known || []).filter(Boolean).map((c) => [squash(c), c]));
  const look = (phrase) => {
    for (const f of taPlaceForms(phrase)) {
      const s = squash(f);
      if (PLACE_ALIAS.has(s)) return PLACE_ALIAS.get(s);
      if (knownMap.has(s)) return { name: cap(knownMap.get(s).trim()), parent: "" };
    }
    return null;
  };
  for (let n = Math.min(4, toks.length - from); n >= 1; n--) {
    for (let i = from; i + n <= toks.length; i++) {
      const hit = look(toks.slice(i, i + n).join(" "));
      if (hit) return { ...hit, start: i, end: i + n, exact: true };
    }
  }
  if (!fuzzy) return null;
  const knownKeys = [...knownMap.values()].map((c) => [phonKey(c), { name: cap(c.trim()), parent: "" }]).filter(([k]) => k.length >= 4);
  let best = null;
  for (let n = Math.min(3, toks.length - from); n >= 1; n--) {
    for (let i = from; i + n <= toks.length; i++) {
      const forms = taPlaceForms(toks.slice(i, i + n).join(""));
      for (const f of forms) {
        const k = phonKey(f);
        if (k.length < 4) continue;
        const max = k.length >= 8 ? 2 : 1;
        for (const [ck, place] of [...PLACE_KEYS, ...knownKeys]) {
          if (Math.abs(ck.length - k.length) > max || ck[0] !== k[0]) continue;
          const d = lev(k, ck, max);
          if (d <= max && (!best || d < best.d)) best = { ...place, start: i, end: i + n, d };
        }
      }
    }
    if (best) break;
  }
  return best;
}

const CITY_LEAD = [/^(?:ok|okay|so|yes|the)\s+/, /^(?:city|town|place|village|area|location|ooru|oor|district|from|it is|its)\s*(?:is|name is|name)?\s+/,
  /^(?:ஊர்|ஊரு|சிட்டி|டவுன்|ஏரியா|இடம்|ஊர் பெயர்|ஊர் பேரு)\s+/];
const CITY_TRAIL = [/\s+(?:city|town|district|dt|side|area|ooru|oor|ஊர்|ஊரு|பக்கம்|மாவட்டம்|தான்|ங்க)$/];
/** "from Madurai" / "மதுரையிலிருந்து" / "kovai" → { value: "Madurai" | "Coimbatore" }; shop's own towns are known too. */
export function parseCity(text, { known = [] } = {}) {
  let p = prep(text);
  const corr = lastCorrection(p);
  if (corr) p = corr;
  // lead words go one at a time, so "from Town Hall" keeps "Town Hall" (a place) instead of losing "town"
  for (let guard = 0; guard < 4; guard++) {
    const whole = words(p);
    const asSaid = whole.length && findPlace(whole, { known, fuzzy: false });
    if (asSaid && asSaid.start === 0 && asSaid.end === whole.length) return { value: asSaid.name, parent: asSaid.parent, known: true };
    const re = CITY_LEAD.find((r) => r.test(p));
    if (!re) break;
    p = p.replace(re, "").trim();
  }
  p = stripAll(p, CITY_TRAIL);
  const toks = trimWords(trimWords(words(p).filter((w) => !/^\d+$/.test(w)), K.FILLERS), K.HONORIFICS);
  if (!toks.length) return { error: "Please say the city or town" };
  let place = findPlace(toks, { known });
  if (place?.parent) { // "Gandhipuram Coimbatore": the town
    const rest = [...toks.slice(0, place.start), ...toks.slice(place.end)];
    const town = rest.length ? findPlace(rest, { known, fuzzy: false }) : null;
    if (town && !town.parent) place = { ...town, start: 0, end: toks.length };
  }
  if (place && (place.end - place.start) >= toks.length - 1) return { value: place.name, parent: place.parent, known: true };
  const said = toks.filter((w) => K.SENTENCE_WORDS.has(w));
  if (said.length >= 2 || toks.length > 4) return place ? { value: place.name, parent: place.parent, known: true } : { error: "Please say only the city or town", sentence: true };
  if (place) return { value: place.name, parent: place.parent, known: true };
  const value = toks.map((w) => cap(hasTamil(w) ? toLatin(taPlaceForms(w).at(-1)).toLowerCase() : w)).join(" ");
  return value.length >= 2 ? { value: value.slice(0, 60), known: false } : { error: "Please say the city or town" };
}

// ================================================================ address
const ADDR_LEAD = [/^(?:ok|okay|so|the)\s+/, /^(?:(?:billing|delivery|site|home|office|shop)\s+)?address\s*(?:is)?\s+/,
  /^(?:முகவரி|அட்ரஸ்|address)\s*(?:என்பது)?\s+/];
const DOOR = /^(?:door|house|flat|plot|shop|old|new)$/;
/** "number 12 by 3 gandhi road first street madurai 625001" → { value: "No. 12/3 Gandhi Road 1st Street",
 *  also: { city: "Madurai", pincode: "625001" } }. Phone numbers inside are passed on too. */
export function parseAddress(text, { known = [] } = {}) {
  let p = prep(text);
  const corr = lastCorrection(p);
  if (corr && corr.split(" ").length >= 2) p = corr;
  p = stripAll(p, ADDR_LEAD);
  const also = {};
  let toks = words(p);
  const ph = findPhone(toks);
  if (ph) {
    also.phone = ph.value;
    let a = ph.start;
    while (a > 0 && /^(phone|mobile|number|cell|contact|ph|is|no)$/.test(toks[a - 1])) a--;
    toks = [...toks.slice(0, a), ...toks.slice(ph.end)];
  }
  // pincode: "pincode 641 001" / "pin six four one zero zero one" / a lone 6-digit number starting with 6
  const pc = toks.findIndex((w, k) => /^(pincode|pin|பின்கோடு)$/.test(w) || (w === "pin" && toks[k + 1] === "code"));
  if (pc >= 0) {
    let k = pc + 1;
    if (toks[k] === "code") k++;
    if (toks[k] === "is" || toks[k] === "number") k++;
    let d = "", e = k;
    while (e < toks.length && d.length < 6) { const n = words(numberize(toks.slice(e, e + 1).join(" "), "phone"))[0]; if (!/^\d+$/.test(n || "")) break; d += n; e++; }
    if (/^\d{6}$/.test(d)) { also.pincode = d; toks = [...toks.slice(0, pc), ...toks.slice(e)]; }
  }
  if (!also.pincode) {
    const k = toks.findIndex((w) => /^[1-9]\d{5}$/.test(w));
    if (k >= 0 && (k === toks.length - 1 || /^6/.test(toks[k]))) { also.pincode = toks[k]; toks.splice(k, 1); }
  }
  toks = words(numberize(toks.join(" "), "address"));
  // the town at the end: "… gandhi road madurai" → city Madurai; an area of a city stays in the address
  let place = null;
  for (let n = Math.min(4, toks.length - 1); n >= 1 && !place; n--) {
    const pl = findPlace(toks.slice(toks.length - n), { known, fuzzy: false });
    if (pl && pl.start === 0 && pl.end === n) place = { ...pl, start: toks.length - n, end: toks.length };
  }
  if (place && place.end === toks.length && place.start > 0) {
    if (place.parent) { also.city = place.parent; toks = [...toks.slice(0, place.start), "\u0003" + place.name]; }
    else { also.city = place.name; toks = toks.slice(0, place.start); }
  }
  // areas said in Tamil letters get their usual English spelling ("சாய்பாபா காலனி" → Saibaba Colony)
  for (let i = 0; i < toks.length; i++) {
    if (!hasTamil(toks[i])) continue;
    const pl = findPlace(toks, { from: i, fuzzy: false });
    if (pl && pl.start === i) { toks.splice(i, pl.end - pl.start, "\u0003" + pl.name); }
  }
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    const w = toks[k], nx = toks[k + 1];
    if (w.startsWith("\u0003")) { out.push(w.slice(1)); continue; }
    if ((w === "number" || w === "no" || w === "நம்பர்" || w === "எண்" || w === "nr") && nx && /^\d/.test(nx)) {
      const prev = out[out.length - 1];
      if (prev && /^(Door|House|Flat|Plot|Shop|Old|New)$/.test(prev)) out.push("No."); else out.push("No.");
      continue;
    }
    if (/^\d+$/.test(w) && (nx === "by" || nx === "slash" || nx === "stroke" || nx === "பை") && /^\d+$/.test(toks[k + 2] || "")) {
      out.push(`${w}/${toks[k + 2]}`); k += 2; continue;
    }
    if (/^\d+$/.test(w) && /^[a-h]$/.test(nx || "") && toks[k + 2]) { out.push(w + nx.toUpperCase()); k++; continue; }
    if (K.ORDINALS[w]) { out.push(K.ORDINALS[w]); continue; }
    if (/^\d+(st|nd|rd|th)$/.test(w)) { out.push(w); continue; }
    if (K.ADDRESS_WORDS[w]) { out.push(K.ADDRESS_WORDS[w]); continue; }
    if (DOOR.test(w) && (nx === "number" || nx === "no")) { out.push(cap(w)); continue; }
    if (w === "st") { out.push("St"); continue; }
    if (w === "rd") { out.push("Rd"); continue; }
    if (w === "opp") { out.push("Opp."); continue; }
    if (hasTamil(w)) { const lat = toLatin(w); out.push(soundLookup(NAME_IX, lat, { fuzzy: true }) || cap(lat.toLowerCase())); continue; }
    out.push(/^\d/.test(w) ? w.toUpperCase() : out.length && /^(to|of|and|the|at|in)$/.test(w) ? w : cap(w));
  }
  const value = out.join(" ").replace(/\bNo\. No\./g, "No.").replace(/\s+/g, " ").trim();
  if (value.length < 3) return { error: "Please say the address — the door number and street", also };
  return { value: value.slice(0, 300), also };
}

// ================================================================ catalogue (product types and products)
const PROD_PHRASES = [[/\bwater\s*proof\b/g, "waterproof"], [/\bply\s*(wood|board)\b/g, "plywood"], [/\bu\s*p\s*v\s*c\b/g, "upvc"],
  [/\bp\s*v\s*c\b/g, "pvc"], [/\bm\s*d\s*f\b/g, "mdf"], [/\bw\s*p\s*c\b/g, "wpc"], [/\bt\s*v\b/g, "tv"], [/\bpre\s*lam(inated)?\b/g, "prelam"],
  [/\brubber\s*wood\b/g, "rubberwood"], [/\bsun\s*mica\b/g, "sunmica"], [/\btilt\s*(and|n)?\s*turn\b/g, "tilt"],
  [/\bglass\s*to\s*glass\b/g, "glass"], [/\bh\s*d\s*h\s*m\s*r\b/g, "hdhmr"], [/\bb\s*w\s*p\b/g, "bwp"], [/\bb\s*w\s*r\b/g, "bwr"],
  [/\bu\s*v\b/g, "uv"], [/\bteak\s*wood\b/g, "teak"], [/\bmodular\s*kitchen\b/g, "kitchen modular"]];
const PROD_STOP = new Set(K.FILLERS);
`a an the of for with and or to some need needs want wants wanted required require requirement please give me us customer he she
 they i we is are was in on at by into type kind model product products item items quality good best also another more one grade
 வேணும் வேண்டும் தேவை கொடுங்க வேணுமாம் வகை மற்றும் அப்புறம் அதோட கூட ஒரு அவருக்கு அவங்களுக்கு`.split(/\s+/).forEach((w) => w && PROD_STOP.add(w));
const stem = (w) => (w.length > 3 && /[^s]s$/.test(w) && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w);
// kinds of thing: naming one of these and not another ("… window") rules out products of the other kind
const HEADS = new Set(["door", "window", "plywood", "board", "laminate", "veneer", "frame", "kitchen", "wardrobe"]);
const sameKind = (a, b) => a === b || ((a === "plywood" || a === "board") && (b === "plywood" || b === "board"));
/** Words of a product name / spoken request, made comparable: Tamil-script English → English, plurals.
 *  syn: also add what shop words mean ("sunmica" → laminate, "ply" → plywood) — for what was said. */
export function productWords(text, { syn = true } = {}) {
  let t = loanify(prep(text));
  for (const [re, to] of PROD_PHRASES) t = t.replace(re, to);
  const out = [];
  for (const w0 of words(t)) {
    if (PROD_STOP.has(w0) || (isDigits(w0) && w0.length < 3)) continue;
    const w = stem(w0);
    out.push(w);
    const s = syn && (K.SHOP_SYNONYMS[w0] || K.SHOP_SYNONYMS[w]);
    if (s && s !== w) out.push(s);
  }
  return [...new Set(out)];
}
function wordMatch(a, b) { // how well a spoken word a fits a catalogue word b (0…1)
  if (a === b) return 1;
  if (/^\d/.test(a) || /^\d/.test(b)) return 0;
  if (a.length >= 3 && b.length > a.length && b.startsWith(a)) return 0.75;
  if (b.length >= 4 && a.length > b.length && a.startsWith(b)) return 0.8;
  const ka = phonKey(a), kb = phonKey(b);
  if (ka.length >= 3 && ka === kb) return 0.85;
  if (ka.length >= 5 && kb.length >= 5 && ka[0] === kb[0] && lev(ka, kb, 1) <= 1) return 0.7;
  return 0;
}

const indexCache = new WeakMap();
/** Index of the catalogue for matching (made once per catalogue). */
export function catalogIndex(catalog) {
  if (!catalog) return { cats: [], prods: [], vocab: new Set(), generic: new Set() };
  if (indexCache.has(catalog)) return indexCache.get(catalog);
  const cats = (catalog.categories || []).filter((c) => !/^charges?$/i.test(String(c.name || "").trim()));
  const okCat = new Set(cats.map((c) => c.id));
  const plain = (t) => productWords(t, { syn: false });
  const prods = (catalog.products || []).filter((p) => okCat.has(p.category_id)).map((p) => {
    const name = plain(p.name);
    const kw = [...new Set([...plain(p.name_ta || ""), ...plain(p.keywords || ""),
      ...(p.model_no ? [String(p.model_no).toLowerCase().replace(/[^a-z0-9]/g, "")] : [])])].filter((w) => !name.includes(w));
    const optVals = [...Object.entries(p.options || {}).filter(([k]) => k !== "sizes").flatMap(([, v]) => (Array.isArray(v) ? v : [])),
      ...(p.variants || []).map((v) => v.name), p.subcategory || ""];
    const opt = [...new Set(optVals.flatMap((o) => plain(o)))].filter((w) => !name.includes(w) && !kw.includes(w));
    return { p, name, kw, opt, heads: name.filter((w) => HEADS.has(w)) };
  });
  const df = new Map();
  for (const e of prods) for (const w of e.name) df.set(w, (df.get(w) || 0) + 1);
  const catIx = cats.map((c) => {
    const rule = K.CATEGORY_WORDS.find(([re]) => re.test(c.name));
    return { c, name: plain(c.name), extra: [...new Set([...plain(c.name_ta || ""), ...(rule ? rule[1] : [])])] };
  });
  // words too common to tell products apart on their own ("door", "plywood", "timber")
  const generic = new Set([...HEADS, ...catIx.flatMap((x) => x.name), ...[...df].filter(([, n]) => n >= 3).map(([w]) => w), "wood"]);
  const ix = { cats: catIx, prods, generic,
    vocab: new Set([...prods.flatMap((e) => [...e.name, ...e.kw]), ...catIx.flatMap((e) => [...e.name, ...e.extra])]) };
  indexCache.set(catalog, ix);
  return ix;
}

function scoreProducts(ix, said, categoryId = null) {
  const pool = categoryId != null ? ix.prods.filter((e) => e.p.category_id === categoryId) : ix.prods;
  const n = Math.max(1, pool.length);
  const df = new Map(), kdf = new Map(), odf = new Map();
  for (const e of pool) {
    for (const w of e.name) df.set(w, (df.get(w) || 0) + 1);
    for (const w of e.kw) kdf.set(w, (kdf.get(w) || 0) + 1);
    for (const w of e.opt) odf.set(w, (odf.get(w) || 0) + 1);
  }
  // too common here to tell products apart ("door" among doors) — but "veneer" among plywood items is not
  const catWords = new Set(ix.cats.flatMap((x) => x.name));
  const generic = (w) => catWords.has(w) || w === "wood" || (df.get(w) || 0) >= 3 || (HEADS.has(w) && (df.get(w) || 0) >= 2)
    || (categoryId == null && ix.generic.has(w) && HEADS.has(w) && (df.get(w) || 0) >= 2);
  // "ply" is just short for plywood (a plain word); "sunmica" means one product (it is not)
  const plainWord = (w) => generic(w) || (!!K.SHOP_SYNONYMS[w] && K.SHOP_SYNONYMS[w].startsWith(w) && generic(K.SHOP_SYNONYMS[w]));
  // the best fit each spoken word finds anywhere: a near-miss here counts less when it is an exact word elsewhere
  const best = new Map(said.map((s) => [s, 0]));
  for (const e of pool) for (const w of [...e.name, ...e.kw, ...e.opt]) for (const s of said) { const q = wordMatch(s, w); if (q > best.get(s)) best.set(s, q); }
  const fit = (w) => said.reduce((m, s) => { let q = wordMatch(s, w); if (q && q < best.get(s)) q *= 0.5; return Math.max(m, q); }, 0);
  const saidHeads = said.filter((s) => HEADS.has(s));
  const out = [];
  for (const e of pool) {
    let hit = 0, tot = 0, nHit = 0, full = true, unique = 0, specific = false;
    for (const w of e.name) {
      const idf = Math.log(1 + n / df.get(w));
      const q = fit(w);
      tot += idf;
      if (q) {
        hit += q * idf; nHit++;
        if (q >= 0.7 && !generic(w)) specific = true;
        if (q >= 0.85 && df.get(w) === 1 && !generic(w)) unique = 0.8;
      }
      if (q < 0.85) full = false;
    }
    let kw = 0;
    for (const w of e.kw) {
      const q = fit(w);
      if (q >= 0.85) kw = Math.max(kw, plainWord(w) ? 0.2 : (kdf.get(w) || 0) + (df.get(w) || 0) === 1 ? 0.9 : 0.45);
    }
    for (const w of e.opt) {
      const q = fit(w);
      if (q >= 0.85) kw = Math.max(kw, plainWord(w) ? 0.1 : (odf.get(w) || 0) + (kdf.get(w) || 0) + (df.get(w) || 0) === 1 ? 0.95 : 0.2);
    }
    if (!nHit && !kw) continue;
    if (!specific && kw < 0.45 && !full) continue;
    let score = (tot ? hit / tot : 0) * 2 + nHit * 0.1 + unique + kw + (full ? 0.3 : 0);
    if (e.heads.length && saidHeads.length) {
      if (saidHeads.some((h) => !e.heads.some((x) => sameKind(h, x)))) score -= 0.6; // "… window" is not this door
      else if (e.heads.every((x) => saidHeads.some((h) => sameKind(h, x)))) score += 0.3;
    }
    out.push({ e, score, full });
  }
  return out.sort((a, b) => b.score - a.score);
}
function scoreCategories(ix, said) {
  const out = [];
  for (const e of ix.cats) {
    let s = 0;
    for (const w of e.name) { const q = said.reduce((m, x) => Math.max(m, wordMatch(x, w)), 0); if (q) s += q * (1 / e.name.length) * 1.5; }
    for (const w of e.extra) { const q = said.reduce((m, x) => Math.max(m, wordMatch(x, w)), 0); if (q >= 0.85) s = Math.max(s, 0.6 + q * 0.4); }
    if (s > 0) out.push({ c: e.c, score: s });
  }
  return out.sort((a, b) => b.score - a.score);
}
/** What product (or kind of product) the words name.
 *  → { product, category, candidates: [products], score } — product null when several fit equally. */
export function matchProduct(text, { catalog, categoryName = "" } = {}) {
  const ix = catalogIndex(catalog);
  const said = Array.isArray(text) ? text : productWords(text);
  if (!said.length) return { product: null, category: null, candidates: [] };
  const catOf = (id) => ix.cats.find((x) => x.c.id === id)?.c || null;
  const chosenCat = categoryName ? ix.cats.find((x) => x.c.name.toLowerCase() === String(categoryName).toLowerCase())?.c : null;
  let list = chosenCat ? scoreProducts(ix, said, chosenCat.id) : [];
  if (!list.length || list[0].score < 0.9) {
    const all = scoreProducts(ix, said);
    if (all.length && (!list.length || all[0].score > list[0].score + 0.6)) list = all;
  }
  const cats = scoreCategories(ix, said);
  const top = list[0], second = list[1];
  if (top && top.score >= 0.9 && (!second || top.score - second.score >= 0.35 || (top.full && !second.full && top.score - second.score >= 0.2))) {
    return { product: top.e.p, category: catOf(top.e.p.category_id), candidates: [top.e.p], score: top.score };
  }
  const near = top ? list.filter((x) => x.score >= top.score - 0.35 && x.score >= 0.5).map((x) => x.e.p) : [];
  const nearCats = [...new Set(near.map((p) => p.category_id))];
  let category = nearCats.length === 1 ? catOf(nearCats[0]) : null;
  if (cats.length && (!category || cats[0].score >= 1) && (cats.length < 2 || cats[0].score - cats[1].score >= 0.2)) category = cats[0].c;
  if (!category && chosenCat && (near.some((p) => p.category_id === chosenCat.id) || !near.length)) category = chosenCat;
  let candidates = category ? near.filter((p) => p.category_id === category.id) : near;
  if (category && !candidates.length) { // "wpc door": the products of that kind whose names have the most of the words said
    const fits = ix.prods.filter((e) => e.p.category_id === category.id)
      .map((e) => ({ e, n: e.name.filter((w) => said.some((s) => wordMatch(s, w) >= 0.85)).length })).filter((x) => x.n > 0);
    const most = Math.max(0, ...fits.map((x) => x.n));
    let best = fits.filter((x) => x.n === most);
    const sameThing = best.filter((x) => x.e.heads.every((h) => said.some((w) => sameKind(w, h)))); // not a door frame for "door"
    if (sameThing.length) best = sameThing;
    candidates = best.map((x) => x.e.p);
  }
  return { product: null, category, candidates, score: top?.score || 0 };
}

// ================================================================ size
const UNIT_OF = { feet: "ft", foot: "ft", ft: "ft", feets: "ft", fit: "ft", fts: "ft", adi: "ft", "அடி": "ft", inch: "in", inches: "in",
  inchu: "in", "அங்குலம்": "in", mm: "mm", millimeter: "mm", millimeters: "mm", millimetre: "mm", millimetres: "mm", ml: "mm", mil: "mm",
  mill: "mm", milli: "mm", cm: "cm", centimeter: "cm", centimeters: "cm", centimetre: "cm", centimetres: "cm", meter: "m", metre: "m",
  meters: "m", metres: "m", mtr: "m" };
const TO_FT = { ft: 1, in: 1 / 12, mm: 1 / 304.8, cm: 1 / 30.48, m: 3.28084 };
const SEP = new Set(["x", "by", "into", "cross", "×", "*", "star", "multiplied", "multiply", "க்கு", "கு", "பை", "இன்டு", "இண்டு", "எக்ஸ்"]);
/** Tokens with numbers and units made plain: "eight by four feet" → ["8","x","4","ft"] */
function measureTokens(text) {
  let t = loanify(prep(text)).replace(/\bm\s+m\b/g, "mm").replace(/\bem\s*em\b/g, "mm").replace(/\bmilli\s*met(er|re)s?\b/g, "mm")
    .replace(/\bin\s+to\b/g, "into").replace(/\bmultiplied\s+by\b/g, "x").replace(/(\d)\s*(?:உ?க்கு|ஆல்)(?=\s|$)/g, "$1 க்கு")
    .replace(/\b(?:length|width|breadth|height|wide|long|thickness|sheet)\b|நீளம்|அகலம்|உயரம்/g, " ");
  const toks = words(numberize(t, "size"));
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    const w = toks[k], prev = out[out.length - 1];
    const prevNum = prev != null && isDigits(prev);
    if (/^\d+\/\d+$/.test(w)) { const [a, b] = w.split("/"); out.push(a, "x", b); continue; }
    if (UNIT_OF[w] && (prevNum || w !== "in" && w !== "m")) { if (prevNum || UNIT_OF[w] !== "in") out.push(UNIT_OF[w]); continue; }
    if (w === "in" && prevNum) { out.push("in"); continue; }
    if (w === "m" && prevNum && toks[k + 1] !== "m") { out.push("m"); continue; }
    if (SEP.has(w)) { out.push("x"); continue; }
    out.push(w);
  }
  return out;
}
/** Dimensions said: [{ a, b, c?, unit, at }] (the first is used). */
function dimsIn(toks) {
  const found = [];
  for (let k = 0; k < toks.length; k++) {
    if (!isDigits(toks[k])) continue;
    let j = k + 1, u1 = null;
    if (TO_FT[toks[j]]) u1 = toks[j++];
    if (toks[j] === "x" && isDigits(toks[j + 1] || "")) {
      const a = Number(toks[k]), b = Number(toks[j + 1]);
      let e = j + 2, u2 = null;
      if (TO_FT[toks[e]]) u2 = toks[e++];
      let c = null, u3 = null;
      if (toks[e] === "x" && isDigits(toks[e + 1] || "")) { c = Number(toks[e + 1]); e += 2; if (TO_FT[toks[e]]) u3 = toks[e++]; }
      found.push({ a, b, c, ua: u1, ub: u2, uc: u3, start: k, end: e });
      k = e - 1;
    } else if (u1 && isDigits(toks[j] || "") && TO_FT[toks[j + 1]]) { // "8 feet 4 feet"
      found.push({ a: Number(toks[k]), b: Number(toks[j]), ua: u1, ub: toks[j + 1], start: k, end: j + 2 });
      k = j + 1;
    }
  }
  return found;
}
const sameSize = (x, y) => Math.abs(x - y) < 0.011;
function sizeChoiceDims(choices) {
  return choices.map((c) => { const m = String(c.value).match(/^([\d.]+)\s*x\s*([\d.]+)\s*(ft|in|mm|cm)?$/i); return m ? { c, a: +m[1], b: +m[2], unit: (m[3] || "ft").toLowerCase() } : null; }).filter(Boolean);
}
/** "eight by four" / "8 x 4 feet" / "எட்டுக்கு நாலு அடி" / "84 by 36 inches" → { value: "8 x 4 ft" } — snapped to a size on screen
 *  when it is one of them. choices: [{ value: "8 x 4 ft" }]. */
export function parseSize(text, { choices = [] } = {}) {
  let p = prep(text);
  const corr = lastCorrection(p);
  if (corr && /\d|one|two|three|four|five|six|seven|eight|nine|ten/.test(corr)) p = corr;
  p = p.replace(/^(?:ok|okay|the)\s+/, "").replace(/^(?:size|அளவு|சைஸ்)\s*(?:is|:)?\s*/, "");
  const opts = sizeChoiceDims(choices);
  const snap = (a, b, unit) => {
    const ft = (v) => v * TO_FT[unit];
    for (const o of opts) {
      const oa = o.a * TO_FT[o.unit], ob = o.b * TO_FT[o.unit];
      const tol = unit === "mm" || unit === "cm" ? 0.03 : 0.011;
      if ((Math.abs(ft(a) - oa) <= tol * Math.max(1, oa) && Math.abs(ft(b) - ob) <= tol * Math.max(1, ob))
        || (Math.abs(ft(b) - oa) <= tol * Math.max(1, oa) && Math.abs(ft(a) - ob) <= tol * Math.max(1, ob))) return o.c.value;
    }
    return null;
  };
  if (opts.length && /\b(standard|normal|regular|usual|full sheet|full size|common)\b/.test(p)) return { value: opts[0].c.value };
  const toks = measureTokens(p);
  const dims = dimsIn(toks);
  if (dims.length) {
    const d = dims[0];
    const thickAfter = d.c != null && (d.uc === "mm" || (!d.uc && d.c <= 50 && d.a <= 20)); // "8 by 4 by 18 mm": 18 mm is the thickness
    let unit = d.ub || d.ua || (thickAfter ? null : d.uc) || null;
    let { a, b } = d;
    if (d.ua && d.ub && d.ua !== d.ub) { a = a * TO_FT[d.ua]; b = b * TO_FT[d.ub]; unit = "ft"; } // 7 feet by 30 inches
    if (!unit) {
      unit = "ft";
      const hit = snap(a, b, "ft") || (a >= 20 && b >= 12 && snap(a, b, "in")) || (a >= 300 && snap(a, b, "mm"));
      if (hit) return { value: hit };
    }
    const hit = snap(a, b, unit) || (unit === "in" && snap(a, b, "in"));
    if (hit) return { value: hit };
    if (d.c != null && !thickAfter) return { value: `${fmt(a)} x ${fmt(b)} x ${fmt(d.c)} ${d.uc || unit}` };
    return { value: `${fmt(a)} x ${fmt(b)} ${unit}` };
  }
  const nums = toks.filter(isDigits);
  if (nums.length === 2 && toks.filter((w) => !isDigits(w) && !TO_FT[w]).length <= 1) { // "eight four"
    const hit = snap(+nums[0], +nums[1], "ft");
    if (hit) return { value: hit };
    if (+nums[0] <= 20 && +nums[1] <= 20) return { value: `${fmt(nums[0])} x ${fmt(nums[1])} ft` };
  }
  if (nums.length === 1) {
    const n = nums[0];
    if (/^\d\d$/.test(n)) { const hit = snap(+n[0], +n[1], "ft"); if (hit) return { value: hit }; } // "84" = 8 by 4
    const u = toks[toks.indexOf(n) + 1];
    if (TO_FT[u]) return { value: `${fmt(n)} ${u}` };
  }
  if (!nums.length) return { error: "Please say the size, for example 8 by 4 feet" };
  return { error: "Please say the size as length by width, for example 8 by 4 feet" };
}

// ================================================================ colour
const COLOUR_INDEX = Object.entries(K.COLOUR_WORDS).flatMap(([name, ws]) => ws.map((w) => [w, name]));
const COLOUR_OF = new Map(COLOUR_INDEX);
/** "teak colour" / "வெள்ளை" / "வைட்" / "off white" → { value } — the colour on screen when it is one of them. */
export function parseColour(text, { choices = [] } = {}) {
  let p = prep(text);
  const corr = lastCorrection(p);
  if (corr) p = corr;
  p = loanify(p);
  for (const [re, to] of K.COLOUR_PHRASES) p = p.replace(re, to);
  p = p.replace(/^(?:ok|okay|the)\s+/, "").replace(/\b(?:colou?r|colours|shade|finish|கலர்ல|கலர்|நிறம்|நிறத்துல|நிறத்தில்)\b/g, " ")
    .replace(/(?:கலர்|நிற)(?:ல|ம்)?$/g, " ").replace(/\s+/g, " ").trim();
  const toks = words(p).filter((w) => !K.FILLERS.has(w));
  if (!toks.length) return { error: "Please say the colour" };
  const vals = choices.map((c) => c.value);
  const norm = (s) => words(prep(s)).join(" ");
  const joined = toks.join(" ");
  const exact = vals.filter((v) => norm(v) && (` ${joined} `).includes(` ${norm(v)} `)).sort((a, b) => b.length - a.length)[0];
  if (exact) return { value: exact };
  const pick = (name) => vals.find((v) => v.toLowerCase() === name.toLowerCase())
    || vals.find((v) => v.toLowerCase().split(" ").includes(name.toLowerCase().split(" ")[0])) || name;
  for (const w of toks) if (COLOUR_OF.has(w)) return { value: pick(COLOUR_OF.get(w)) };
  for (const w of toks) { // sounds like one on screen: "வால்நட்" → Walnut
    const v = vals.find((x) => x.toLowerCase().split(/\s+/).some((y) => y.length >= 3 && phonKey(y) === phonKey(w)));
    if (v) return { value: v };
    const c = COLOUR_INDEX.find(([cw]) => /^[a-z]{3,}$/.test(cw) && phonKey(cw) === phonKey(w));
    if (c) return { value: pick(c[1]) };
  }
  if (toks.length > 3 || toks.filter((w) => K.SENTENCE_WORDS.has(w)).length >= 2) return { error: "Please say only the colour", sentence: true };
  if (toks.every((w) => K.SENTENCE_WORDS.has(w) || K.FILLERS.has(w) || w.length < 3)) return { error: "Please say the colour" };
  return { value: toks.map((w) => cap(hasTamil(w) ? toLatin(w).toLowerCase() : w)).join(" ").slice(0, 60) };
}

// ================================================================ type / thickness
/** "eighteen mm" / "18 ml" / "three fourth inch" / "sliding" / "4 by 2 and half" → one of the product's types. */
export function parseVariant(text, { variants = [] } = {}) {
  const names = variants.map((v) => (typeof v === "string" ? v : v.name));
  if (!names.length) return { error: "This product has no types" };
  let p = prep(text);
  const corr = lastCorrection(p);
  if (corr) p = corr;
  const norm = (s) => measureTokens(s).join(" ");
  const said = norm(p);
  const exact = names.find((n) => norm(n) === said || words(prep(n)).join(" ") === words(loanify(p)).join(" "));
  if (exact) return { value: exact };
  // window / door types by their words
  const lw = productWords(p);
  for (const [name, ws] of Object.entries(K.VARIANT_WORDS)) {
    if (names.includes(name) && lw.some((w) => ws.includes(w) || ws.some((x) => x.length >= 4 && phonKey(x) === phonKey(w)))) return { value: name };
  }
  const toks = measureTokens(p);
  // sizes like "3 x 2 in"
  const dimNames = names.map((n) => ({ n, d: dimsIn(measureTokens(n))[0] })).filter((x) => x.d);
  const dims = dimsIn(toks)[0];
  if (dims && dimNames.length) {
    const hit = dimNames.find((x) => (sameSize(x.d.a, dims.a) && sameSize(x.d.b, dims.b)) || (sameSize(x.d.a, dims.b) && sameSize(x.d.b, dims.a)));
    if (hit) return { value: hit.n };
  }
  // thickness in mm (or said in inches)
  const mmNames = names.map((n) => ({ n, mm: (n.match(/^([\d.]+)\s*mm$/i) || [])[1] })).filter((x) => x.mm != null).map((x) => ({ n: x.n, mm: +x.mm }));
  const nums = [];
  toks.forEach((w, k) => { if (isDigits(w)) nums.push({ v: +w, u: TO_FT[toks[k + 1]] ? toks[k + 1] : null }); });
  if (mmNames.length && nums.length) {
    for (const { v, u } of nums) {
      if (u !== "in") { const hit = mmNames.find((x) => sameSize(x.mm, v)); if (hit) return { value: hit.n }; }
      if (u === "in" || (v <= 1.5 && !mmNames.some((x) => x.mm <= 1.5))) {
        const mm = v * 25.4;
        const near = mmNames.map((x) => ({ ...x, d: Math.abs(x.mm - mm) })).sort((a, b) => a.d - b.d)[0];
        if (near && near.d <= 1.6) return { value: near.n };
      }
    }
    return { error: `There is no ${nums.map((x) => fmt(x.v)).join(" or ")} mm. Please choose ${mmNames.map((x) => x.n).slice(0, 8).join(", ")}` };
  }
  // words of the type name ("tilt and turn")
  let best = null, top = 0;
  for (const n of names) {
    const nw = productWords(n);
    if (!nw.length) continue;
    const s = nw.filter((w) => lw.some((x) => wordMatch(x, w) >= 0.85)).length / nw.length;
    if (s > top) { top = s; best = n; }
  }
  if (best && top >= 0.5) return { value: best };
  return { error: "Please tap or say one of the types shown" };
}

// ================================================================ quantity
/** "ten sheets" / "a dozen" / "பத்து" / "இருபத்தஞ்சு" / "to" → { value: "10" } */
export function parseQty(text) {
  let p = loanify(prep(text));
  const corr = lastCorrection(p);
  if (corr) p = corr;
  p = p.replace(/^(?:quantity|qty|count|total|எண்ணிக்கை)\s*(?:is|:)?\s*/, "");
  if (/^(?:single|only one|just one|one only|ஒன்னே ஒன்னு|ஒண்ணு மட்டும்)$/.test(p)) return { value: "1" };
  if (/^(?:a\s+)?pair$/.test(p)) return { value: "2" };
  if (/^(?:then|than|tin|tan)(?:\s+(?:sheets?|nos|pieces?))?$/.test(p)) return { value: "10" };
  const n = words(numberize(p, "qty")).filter(isDigits).map(Number)[0];
  if (n == null) return { error: "Please say the quantity as a number, for example 10" };
  if (!(n > 0)) return { error: "The quantity must be more than 0" };
  if (n > 100000) return { error: `${n} looks too big. Please say the quantity again` };
  return { value: fmt(n) };
}

// ================================================================ yes / no
const NO_RE = /(?:^|\s)(?:no|nope|nah|nothing|not needed|not now|not required|no need|dont|do not|thats all|that is all|thats it|that is it|done|finish|finished|enough|no more|nothing else|stop|illa|illai|vendam|venam|venda|pothum|podhum|mudinjathu|mudinjudhu|not correct|wrong|incorrect|இல்லை|இல்ல|வேண்டாம்|வேணாம்|வேணாங்க|போதும்|முடிஞ்சது|முடிந்தது|அவ்வளவு தான்|அவ்வளவுதான்|தப்பு|தவறு)(?=\s|$)/;
const YES_RE = /(?:^|\s)(?:yes|yeah|yea|yep|yup|ya|yah|haan|han|sure|ok|okay|okey|correct|right|fine|perfect|good|great|proceed|go ahead|of course|definitely|absolutely|add|another|one more|more|aama|aamaa|ama|amam|seri|sari|venum|vendum|innoru|innum|ஆமா|ஆமாம்|ஆம்|சரி|வேணும்|வேண்டும்|இன்னொன்று|இன்னொரு|இன்னும்|கரெக்ட்|ஆமாங்க|சரிங்க)(?=\s|$)/;
/** → { value: "Yes" | "No" } or { error } */
export function parseYesNo(text) {
  const p = loanify(prep(text));
  if (!p) return { error: "Please say yes or no" };
  if (/\bno problem\b/.test(p)) return { value: "Yes" };
  if (NO_RE.test(p)) return { value: "No" };
  if (YES_RE.test(p)) return { value: "Yes" };
  return { error: "Please say yes or no" };
}

// ================================================================ commands
const FIELD_WORDS = [
  ["name", /\b(?:name|பெயர்|பேரு|பேர்|நேம்)\b|பெயர|பேர/],
  ["phone", /\b(?:phone|mobile|number|cell|contact|போன்|மொபைல்|நம்பர்|கைபேசி)\b|மொபைல்|நம்பர|போன/],
  ["address", /\b(?:address|street|door number|முகவரி|அட்ரஸ்)\b|முகவரி|அட்ரஸ/],
  ["city", /\b(?:city|town|place|ooru|oor|village|ஊர்|ஊரு|சிட்டி)\b|ஊர/],
  ["req_size", /\b(?:size|sizes|அளவு|சைஸ்)\b|அளவ/],
  ["req_colour", /\b(?:colou?r|shade|finish|நிறம்|கலர்)\b|நிற|கலர/],
  ["est_variant", /\b(?:thickness|mm|grade|தடிமன்)\b|தடிம/],
  ["est_qty", /\b(?:quantity|qty|count|how many)\b|எண்ணிக்கை|எத்தனை/],
  ["req_product_type", /\b(?:product type|type of product|category)\b|வகை/],
  ["req_product", /\b(?:product|model|item)\b|பொருள|மாடல்/],
];
/** Spoken commands: { cmd: "back" | "repeat" | "help" | "stop" | "restart" | "next" | "change", field? } or null. */
export function detectCommand(text) {
  const p = loanify(prep(text));
  if (!p || words(p).length > 7) return null;
  if (/^(?:go\s+)?back$|^previous(?:\s+question)?$|^(?:go\s+to\s+)?(?:the\s+)?(?:last|previous)\s+(?:one|question)$|^(?:பின்னால்|பின்னாடி|முந்தைய கேள்வி|பின்னால போ)$/.test(p)) return { cmd: "back" };
  if (/^(?:repeat|again|pardon|what|sorry|say (?:it|that )?again|come again|once more|repeat (?:it|that|the question)|what did you say|i didnt hear|didnt hear|மறுபடியும்|மறுபடி சொல்லு|திரும்ப சொல்லு(?:ங்க)?|திரும்ப|என்ன(?:ங்க)?|புரியல)$/.test(p)) return { cmd: "repeat" };
  if (/^(?:help|what (?:can|should|do) i say|how (?:to|do i) use (?:this|it)?|options|commands|உதவி)$/.test(p)) return { cmd: "help" };
  if (/^(?:stop|stop listening|be quiet|quiet|silence|pause|mute|நிறுத்து|நிறுத்துங்க)$/.test(p)) return { cmd: "stop" };
  if (/^(?:start (?:again|over)|restart|reset|begin again|from (?:the )?(?:start|beginning)|முதல்ல இருந்து|மறுபடி ஆரம்பி|முதலில் இருந்து)$/.test(p)) return { cmd: "restart" };
  if (/^(?:next|ok next|continue|go on|அடுத்து|அடுத்தது|அடுத்த கேள்வி)$/.test(p)) return { cmd: "next" };
  const change = /\b(?:change|edit|correct|fix|update|modify|wrong|mistake|re ?enter|go to|go back to|back to)\b/.test(p) || /மாத்து|மாற்று|மாத்த|மாற்ற|தப்பு|தப்பா|தவறு/.test(p);
  if (change) {
    for (const [field, re] of FIELD_WORDS) if (re.test(p)) return { cmd: "change", field };
  }
  return null;
}

// ================================================================ products said in a sentence
const QTY_UNIT_SET = new Set([...K.QTY_UNITS, ...K.QTY_UNITS_TA]);
const WOOD_COLOURS = ["teak", "oak", "mahogany", "walnut"];
/** One product with its details: "10 sheets of 18 mm commercial plywood 8 by 4 teak colour" →
 *  { req_product_type, req_product, req_size, req_colour, est_variant, est_qty, candidates } (only what was said). */
export function parseProductLine(text, { catalog, categoryName = "", sizesFor = null } = {}) {
  const out = {};
  let toks = measureTokens(text);
  // size (a length × width)
  const dims = dimsIn(toks).filter((d) => !(d.ua === "mm" || d.ub === "mm") || d.a > 100);
  let sizeToks = null;
  if (dims.length) { sizeToks = toks.slice(dims[0].start, dims[0].end); toks = [...toks.slice(0, dims[0].start), ...toks.slice(dims[0].end)]; }
  // thickness "18 mm"
  let thick = null;
  const mk = toks.findIndex((w, k) => isDigits(w) && toks[k + 1] === "mm");
  if (mk >= 0) { thick = toks.slice(mk, mk + 2).join(" "); toks.splice(mk, 2); }
  // quantity: "10 sheets", "10 nos", or a number left on its own
  let qty = null;
  const qk = toks.findIndex((w, k) => isDigits(w) && QTY_UNIT_SET.has(toks[k + 1]));
  if (qk >= 0) { qty = toks[qk]; toks.splice(qk, 1); } else {
    const qn = toks.findIndex((w, k) => isDigits(w) && /^(quantity|qty)$/.test(toks[k - 1] || ""));
    if (qn >= 0) { qty = toks[qn]; toks.splice(qn - 1, 2); }
  }
  // colour words ("white", "தேக்கு கலர்"). A wood word (teak, oak …) is the colour only when it is not the product itself:
  // "flush door 7 by 3 teak" → colour Teak; "burma teak" → the timber Burma Teak.
  let colour = null, m = null;
  {
    let c = toks.join(" ");
    for (const [re, to] of K.COLOUR_PHRASES) c = c.replace(re, to);
    const ctoks = words(c);
    const said = ctoks.some((w) => /^(colou?r|shade|finish)$/.test(w));
    const rest = (cw) => ctoks.filter((w) => w !== cw && !/^(colou?r|shade|finish)$/.test(w));
    const plain = ctoks.find((w) => COLOUR_OF.has(w) && !WOOD_COLOURS.includes(w));
    const wood = ctoks.find((w) => COLOUR_OF.has(w) && WOOD_COLOURS.includes(w));
    if (plain) { colour = COLOUR_OF.get(plain); toks = rest(plain); }
    if (wood && !colour) {
      if (said) { colour = COLOUR_OF.get(wood); toks = rest(wood); } else {
        const without = matchProduct(rest(wood).join(" "), { catalog, categoryName });
        const ix = catalogIndex(catalog);
        const kindHasWood = (cat) => ix.prods.some((e) => e.p.category_id === cat.id && e.name.includes(wood));
        if ((without.product && !productWords(without.product.name, { syn: false }).includes(wood))
          || (!without.product && without.category && !kindHasWood(without.category))) {
          colour = COLOUR_OF.get(wood); toks = rest(wood); m = without;
        }
      }
    }
  }
  if (!m) m = matchProduct(toks.join(" "), { catalog, categoryName });
  if (m.category) out.req_product_type = m.category.name;
  if (m.product) out.req_product = m.product.name;
  else if (m.candidates.length) out.candidates = m.candidates.map((p) => p.name);
  const p = m.product;
  if (!qty) { // a number left over is the quantity when it is not the size or thickness
    const rest = toks.filter(isDigits);
    if (rest.length === 1 && Number(rest[0]) > 0 && Number(rest[0]) <= 10000) qty = rest[0];
  }
  if (qty) out.est_qty = fmt(qty);
  if (sizeToks) {
    const r = parseSize(sizeToks.join(" "), { choices: p && sizesFor ? sizesFor(p) : [] });
    if (r.value) out.req_size = r.value;
  }
  if (p && (p.variants || []).length) {
    const vText = thick || toks.join(" ");
    const r = parseVariant(vText, { variants: p.variants });
    if (r.value) out.est_variant = r.value;
    else if (thick) out.thickness = thick;
    if (!out.est_variant && sizeToks && p.variants.some((v) => /\d\s*x\s*\d/.test(v.name))) { // a door frame "4 by 2" is its type
      const r2 = parseVariant(sizeToks.join(" "), { variants: p.variants });
      if (r2.value) { out.est_variant = r2.value; delete out.req_size; }
    }
  } else if (thick) out.thickness = thick;
  if (colour) out.req_colour = colour;
  else if (p) { // finish names that are colours only for this product ("teak finish" door)
    const finishes = [...(p.options?.Colour || []), ...(p.options?.Finish || [])];
    const f = finishes.find((x) => toks.some((w) => w === x.toLowerCase()));
    if (f && words(prep(f)).length === 1 && !productWords(p.name).includes(f.toLowerCase())) out.req_colour = f;
  }
  return out;
}

// ================================================================ everything in one sentence
const CUES = [
  ["name", ["customer name is", "customers name is", "customer name", "customers name", "client name", "party name", "name is", "my name is",
    "his name is", "her name is", "name", "this is", "i am", "customer", "கஸ்டமர் பேரு", "கஸ்டமர் நேம்", "பெயர்", "பேரு", "பேர்", "நேம்"]],
  ["phone", ["mobile number is", "phone number is", "mobile number", "phone number", "contact number", "cell number", "whatsapp number",
    "mobile no", "phone no", "number is", "mobile", "phone", "contact", "cell", "போன் நம்பர்", "மொபைல் நம்பர்", "போன்", "மொபைல்", "கைபேசி"]],
  ["address", ["billing address", "address is", "address", "door number", "door no", "house number", "house no", "flat number", "flat no",
    "plot number", "plot no", "முகவரி", "அட்ரஸ்", "கதவு எண்", "வீட்டு எண்"]],
  ["city", ["city is", "city", "town is", "town", "place is", "place", "village", "location", "ooru", "from", "ஊர்", "ஊரு", "சிட்டி", "டவுன்"]],
  ["product", ["he needs", "she needs", "they need", "he wants", "she wants", "they want", "needs", "need", "wants", "want", "wanted",
    "requires", "require", "required", "looking for", "requirement", "order", "ordered", "enquiry for", "quotation for", "estimate for",
    "வேணும்", "வேண்டும்", "தேவை", "வேணுமாம்"]],
];
const CUE_LIST = CUES.flatMap(([slot, list]) => list.map((c) => [words(c), slot])).sort((a, b) => b[0].length - a[0].length);
// words that make a shop's name (plural / trade forms only: "timber" alone is a product, "Timbers" is a shop)
const BIZ_NAME = new Set(K.BUSINESS_WORDS.filter((w) => !["timber", "interior", "hardware", "mill", "saw", "wood"].includes(w)));
// joining words left at the edge of a part of the sentence ("Senthil and my | number …")
const SEG_EDGE = new Set(["and", "my", "his", "her", "their", "the", "is", "also", "then", "plus", "with", "ok", "okay", "so", "sir",
  "madam", "of", "for", "number", "mobile", "phone", "cell", "மற்றும்", "அப்புறம்", "அவர்", "அவருக்கு"]);
/**
 * Picks out every answer in a sentence. ctx: { catalog, known: { name: [], city: [] }, step, sizesFor }.
 * → { name, phone, address, city, pincode, products: [ {req_product_type, req_product, …} ], found: ["name", …] }
 */
export function understand(text, ctx = {}) {
  const p = loanify(prep(text));
  const res = { products: [], found: [], guessed: [] };
  let toks = words(p);
  const ph = findPhone(toks);
  if (ph) { res.phone = ph.value; toks = [...toks.slice(0, ph.start), "|", ...toks.slice(ph.end)]; }
  // a pincode: "pincode 641 001" / a lone 6-digit number starting with 6
  const pc = toks.findIndex((w, k) => /^(pincode|pin)$/.test(w) && /^\d{6}$/.test(toks[k + 1] || ""));
  if (pc >= 0) { res.pincode = toks[pc + 1]; toks.splice(pc, 2, "|"); } else {
    const k = toks.findIndex((w) => /^6\d{5}$/.test(w));
    if (k >= 0) { res.pincode = toks[k]; toks.splice(k, 1, "|"); }
  }
  // segments by cue words
  const segs = [];
  let cur = { slot: null, toks: [] };
  for (let k = 0; k < toks.length;) {
    if (toks[k] === "|") { if (cur.toks.length || cur.slot) segs.push(cur); cur = { slot: null, toks: [] }; k++; continue; }
    const cue = CUE_LIST.find(([cw]) => cw.every((w, j) => toks[k + j] === w));
    // "number" right after an address word belongs to the address ("door number 12")
    if (cue && !(cue[1] === "name" && cur.slot === "name" && cur.toks.length === 0)) {
      if (cue[1] === "product" && ["வேணும்", "வேண்டும்", "தேவை", "வேணுமாம்"].includes(cue[0][0])) { // Tamil: the product comes before the word
        if (cur.slot == null) cur.slot = "product";
        segs.push(cur); cur = { slot: null, toks: [] }; k += cue[0].length; continue;
      }
      if (cur.toks.length || cur.slot) segs.push(cur);
      cur = { slot: cue[1], toks: [] };
      k += cue[0].length;
      continue;
    }
    cur.toks.push(toks[k]);
    k++;
  }
  if (cur.toks.length || cur.slot) segs.push(cur);
  const ix = catalogIndex(ctx.catalog);
  const isProducty = (ts) => {
    const pw = productWords(ts.join(" "));
    return pw.some((w) => ix.vocab.has(w)) || ts.some((w, k) => isDigits(w) && QTY_UNIT_SET.has(ts[k + 1]));
  };
  const isStreety = (ts) => ts.some((w) => K.STREET_WORDS.has(w)) || (isDigits(ts[0] || "") && ts.length >= 2 && !isProducty(ts));
  const known = ctx.known || {};
  // where a product begins in a run of words (with the quantity / size said before it), or -1
  const productStart = (ts) => {
    let k = ts.findIndex((w) => productWords(w).some((x) => ix.vocab.has(x)));
    if (k < 0) return -1;
    while (k > 0 && (isDigits(ts[k - 1]) || (wordNum(ts[k - 1]) && !K.NAMES.includes(cap(ts[k - 1]))) || QTY_UNIT_SET.has(ts[k - 1])
      || ["of", "x", "by", "mm", "ft", "feet", "inch", "a", "dozen"].includes(ts[k - 1]))) k--;
    return k;
  };
  // "ravi kumar madurai plywood" / "ரவி குமார் மதுரை பிளைவுட் வேணும்": the name and town come first, then the product
  const parts = [];
  for (const s of segs) {
    const ts = trimWords([...s.toks], SEG_EDGE);
    if (!ts.length) continue;
    // a shop's name keeps its trade words: "Sri Murugan Timbers", "Ganesh Plywoods" (not a name + a product)
    if ((s.slot === "name" || (!s.slot && !parts.length && (!ctx.step || ctx.step === "name"))) && ts.some((w) => BIZ_NAME.has(w)) && !ts.some(isDigits)) {
      parts.push({ slot: "name", toks: ts });
      continue;
    }
    if (s.slot !== "address" && s.slot !== "phone") {
      const k = productStart(ts);
      if (k > 0) { parts.push({ slot: s.slot === "product" ? null : s.slot, toks: ts.slice(0, k) }, { slot: "product", toks: ts.slice(k) }); continue; }
      if (k === 0 && !s.slot) { parts.push({ slot: "product", toks: ts }); continue; }
    }
    parts.push({ slot: s.slot, toks: ts });
  }
  for (const s of parts) {
    if (!s.toks.length) continue;
    let slot = s.slot;
    if (!slot) {
      const pl = findPlace(s.toks, { known: known.city, fuzzy: false });
      if (isProducty(s.toks)) slot = "product";
      else if (ctx.step === "address") slot = "address"; // the question on screen decides words that could be anything
      else if (ctx.step === "city" && pl) slot = "city";
      else if (isStreety(s.toks)) slot = "address";
      else if (pl && pl.start === 0 && pl.end === s.toks.length) slot = "city";
      else if (!res.name && s.toks.length <= 6) { slot = "name"; if (ctx.step && ctx.step !== "name") res.guessed.push("name"); }
    }
    const text2 = s.toks.join(" ");
    if (slot === "name" && !res.name) {
      // "ravi kumar from madurai" is split by the "from" cue; "ravi kumar madurai" — a known town at the end
      let ts = s.toks;
      const pl = ts.length >= 2 ? findPlace(ts, { known: known.city, fuzzy: false, from: Math.max(1, ts.length - 3) }) : null;
      if (pl && pl.end === ts.length && pl.start >= 1) { if (!res.city) res.city = pl.name; ts = ts.slice(0, pl.start); }
      if (isProducty(ts) && ts.length > 2 && !ts.some((w) => BIZ_NAME.has(w))) { res.products.push(...splitProducts(ts.join(" "), ctx)); continue; }
      const r = parseName(ts.join(" "), { known: known.name });
      if (r.value) res.name = r.value;
    } else if (slot === "address" && !res.address) {
      const r = parseAddress(text2, { known: known.city });
      if (r.value) { res.address = r.value; if (r.also.city && !res.city) res.city = r.also.city; if (r.also.pincode) res.pincode = r.also.pincode; }
    } else if (slot === "city" && !res.city) {
      const r = parseCity(text2, { known: known.city });
      if (r.value) res.city = r.value;
    } else if (slot === "product") {
      res.products.push(...splitProducts(text2, ctx));
    } else if (slot === "phone" && !res.phone) {
      const r = parsePhone(text2);
      if (r.value) res.phone = r.value;
    }
  }
  res.products = res.products.filter((x) => x.req_product || x.req_product_type);
  res.found = ["name", "phone", "address", "city", "pincode"].filter((k) => res[k]);
  if (res.products.length) res.found.push("products");
  return res;
}
/** "10 sheets commercial ply and 2 flush doors 7 by 3" → two products */
export function splitProducts(text, ctx = {}) {
  const t = words(loanify(prep(text)));
  const parts = [];
  let cur = [];
  for (let k = 0; k < t.length; k++) {
    const w = t[k];
    if (["and", "also", "plus", "then", "another", "மற்றும்", "அப்புறம்", "அதோட", "கூட", "அப்பறம்"].includes(w) && cur.length) {
      const rest = t.slice(k + 1);
      const ix = catalogIndex(ctx.catalog);
      const restHasProduct = productWords(rest.join(" ")).some((x) => ix.vocab.has(x));
      const curHasProduct = productWords(cur.join(" ")).some((x) => ix.vocab.has(x));
      if (restHasProduct && curHasProduct) { parts.push(cur); cur = []; continue; }
    }
    cur.push(w);
  }
  if (cur.length) parts.push(cur);
  return parts.map((ts) => parseProductLine(ts.join(" "), ctx)).filter((x) => x.req_product || x.req_product_type);
}

/** A mobile number inside a run of words: { value, start, end } (token positions) or null. */
export function findPhone(toks) {
  const tokNum = (w, k) => {
    if (/^\d+$/.test(w)) return w;
    if (w in EN_DIGIT) return String(EN_DIGIT[w]);
    if ((w === "oh" || w === "o") && (/^\d+$/.test(toks[k - 1] || "") || toks[k - 1] in EN_DIGIT)) return "0";
    const n = wordNum(w);
    if (n && n.kind !== "scale" && n.kind !== "stem" && Number.isInteger(n.v) && !n.after?.length) return String(n.v);
    return null;
  };
  for (let i = 0; i < toks.length; i++) {
    let d = "", k = i, lastGood = null;
    while (k < toks.length) {
      const w = toks[k];
      if ((w === "double" || w === "triple") && k + 1 < toks.length) {
        const n = tokNum(toks[k + 1], k + 1);
        if (n == null) break;
        d += n[0].repeat(w === "double" ? 2 : 3) + n.slice(1); k += 2;
      } else {
        const n = tokNum(w, k);
        if (n == null) break;
        d += n; k++;
      }
      const m = normMobile(d);
      if (isMobile(m) && d.length >= 10 && d.length <= 13) {
        lastGood = { value: m, start: i, end: k };
        const nx = toks[k];
        if (nx == null || !/^\d+$/.test(nx)) return lastGood; // "… 12578 two flush doors": "two" is a quantity
      }
      if (d.length > 13) break;
    }
    if (lastGood) return lastGood;
  }
  return null;
}
