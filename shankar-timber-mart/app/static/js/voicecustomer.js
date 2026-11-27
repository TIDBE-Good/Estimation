// Voice-guided "New customer": asks one question at a time (spoken aloud + on screen), listens to the answer,
// fills it in and moves on. Ends with a summary: ✓ adds the customer, ✗ cancels. Typing always works too.
import { api, qs } from "./api.js";
import { icon } from "./icons.js";
import { speechSupported, startListening } from "./assistant.js";
import { confirmDialog, digitAttrs, esc, modal, store, toast } from "./ui.js";
import { bindCustomSizeEnter, catalog, categoryChoices, categoryOf, colourChoices, customSizeHTML, pickerHTML, priceLabel, productCategories,
  productChoices, productOf, productsForCustomers, rateOf, readCustomSize, sizeChoices } from "./reqpicker.js";
import { closestBySound, hasTamil, soundsAlike, toLatin } from "./tamil.js";
import { learn, loadMemory, recall, vocabulary } from "./voicelearn.js";

// ---------------------------------------------------------------- spoken-text helpers (exported for reuse/tests)
const DIGIT_WORDS = {
  zero: 0, oh: 0, o: 0, one: 1, won: 1, two: 2, to: 2, too: 2, three: 3, tree: 3, four: 4, for: 4, five: 5,
  six: 6, seven: 7, eight: 8, ate: 8, nine: 9,
  "பூஜ்ஜியம்": 0, "ஒன்று": 1, "ஒண்ணு": 1, "இரண்டு": 2, "ரெண்டு": 2, "மூன்று": 3, "மூணு": 3, "நான்கு": 4, "நாலு": 4,
  "ஐந்து": 5, "அஞ்சு": 5, "ஆறு": 6, "ஏழு": 7, "எட்டு": 8, "ஒன்பது": 9, "ஒம்பது": 9, "பூஜ்யம்": 0, "சைபர்": 0, "ஜீரோ": 0,
};
const TA_REPEAT = { "டபுள்": "double", "இரட்டை": "double", "டிரிபிள்": "triple", "ட்ரிபிள்": "triple" };

/** "nine eight double four 3 2 1 0 9 9" -> "9844321099" */
export function spokenDigits(text) {
  const toks = String(text || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").split(" ").filter(Boolean);
  let out = "", rep = 1;
  for (const t of toks) {
    if (t === "double" || TA_REPEAT[t] === "double") { rep = 2; continue; }
    if (t === "triple" || TA_REPEAT[t] === "triple") { rep = 3; continue; }
    if (/^\d+$/.test(t)) out += t[0].repeat(rep) + t.slice(1);
    else if (t in DIGIT_WORDS) out += String(DIGIT_WORDS[t]).repeat(rep);
    else continue;
    rep = 1;
  }
  return out;
}

function phoneFrom(text) {
  let d = spokenDigits(text);
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (!/^[6-9]\d{9}$/.test(d)) return { error: d.length ? `I heard ${d.length} digits (${d}). A mobile number has 10 digits` : "I could not hear a number" };
  return { value: d };
}

const clean = (t) => String(t || "").replace(/\s+/g, " ").trim().replace(/[.!?,]+$/, "");
const title = (t) => t.split(" ").map((w) => (/^[a-z]/i.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
const strip = (t, re) => clean(clean(t).replace(re, ""));

function emailFrom(text) {
  const e = clean(text).toLowerCase()
    .replace(/\s*(at the rate( of)?|at)\s+/g, "@").replace(/\s+dot\s+|\s+dot$/g, ".").replace(/\s*underscore\s*/g, "_")
    .replace(/\s*(dash|hyphen)\s*/g, "-").replace(/\s+/g, "");
  return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e) ? { value: e } : { error: "That does not look like an email address. You can type it" };
}

function gstinFrom(text) {
  const map = { ...DIGIT_WORDS, zed: "z", zee: "z", why: "y", see: "c", sea: "c", bee: "b", pee: "p", tea: "t", you: "u", are: "r", eye: "i", jay: "j", kay: "k", ex: "x", em: "m", en: "n", el: "l", ef: "f" };
  const toks = clean(text).toLowerCase().split(/[\s-]+/);
  const g = toks.map((t) => (t in map ? String(map[t]) : t)).join("").replace(/[^0-9a-z]/g, "").toUpperCase();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(g)) return { error: `GSTIN must be 15 characters like 33ABCDE1234F1Z5${g ? ` (I got ${g})` : ""}. You can type it` };
  return { value: g };
}

function stateFrom(text) {
  const l = strip(text, /^(the\s+)?state\s*(is|:)?\s*/i).toLowerCase();
  if (/தமிழ்|^tn$|tamil/.test(l)) return { value: "Tamil Nadu" };
  const st = store.meta?.states || [];
  const s = st.find((x) => x.name.toLowerCase() === l) || st.find((x) => l.includes(x.name.toLowerCase()))
    || (l.length >= 3 && st.find((x) => x.name.toLowerCase().startsWith(l)));
  return s ? { value: s.name } : { error: `I could not find the state “${clean(text)}”` };
}

// ---------------------------------------------------------------- requirement helpers (matched against the catalogue)
const STOP = new Set(["a", "an", "the", "some", "of", "and", "for", "with", "i", "he", "she", "they", "we", "need", "needs", "want", "wants", "wanted", "looking", "like", "please"]);
const norm = (t) => String(t || "").toLowerCase().replace(/&/g, " ").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const stem = (w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w); // doors -> door, windows -> window
const words = (t) => norm(t).split(" ").filter((w) => w.length >= 2 && !STOP.has(w)).map(stem);
const sameWord = (a, b) => a === b || (a.length >= 3 && b.startsWith(a)) || (b.length >= 3 && a.startsWith(b))
  || ((hasTamil(a) || hasTamil(b)) && soundsAlike(a, b)); // Tamil script ~ English by sound: "பிளைவுட்" ~ plywood (English is spelled already)

/** Best catalogue entry for what was said, or null when nothing (or more than one equally) matches. */
export function bestMatch(text, items, names, extra = () => []) {
  const said = words(text);
  if (!said.length) return null;
  let best = null, top = 0, tie = false;
  for (const it of items) {
    const nameSets = names(it).filter(Boolean).map(words).filter((w) => w.length);
    if (!nameSets.length) continue;
    if (nameSets.some((w) => w.join(" ") === said.join(" "))) return it; // exact name
    let score = 0;
    for (const w of nameSets) {
      const hit = w.filter((x) => said.some((y) => sameWord(x, y))).length;
      if (hit) score = Math.max(score, hit / w.length + hit * 0.5);
    }
    const ex = new Set(extra(it).filter(Boolean).flatMap(words));
    score += said.filter((y) => ex.has(y)).length * 0.3;
    if (score > top) { best = it; top = score; tie = false; } else if (score && score === top) tie = true;
  }
  return top > 0 && !tie ? best : null;
}

const LEAD = /^(((i|he|she|they|we|customer)\s+)?(needs?|wants?|wanted|is looking for|looking for)\s+)?((the|a|an)\s+)?/i;

function productTypeFrom(text) {
  const said = strip(strip(text, LEAD), /^(product\s+)?(type|category|kind)\s*(is|:)?\s*/i);
  if (!said) return { error: "Please say the type of product" };
  const categories = productCategories(), products = productsForCustomers(); // not "Charges"
  const c = bestMatch(said, categories, (x) => [x.name, x.name_ta],
    (x) => products.filter((p) => p.category_id === x.id).map((p) => p.name));
  return { value: c ? c.name : title(said) };
}

function productFrom(text, data) {
  const said = strip(strip(text, LEAD), /^(product\s*(name)?|item)\s*(is|:)?\s*/i);
  if (!said) return { error: "Please say the product name" };
  const all = productsForCustomers(); // not "Charges"
  const cat = categoryOf(data.req_product_type);
  const names = (p) => [p.name, p.name_ta, p.model_no];
  const p = (cat && bestMatch(said, all.filter((x) => x.category_id === cat.id), names, (x) => [x.subcategory]))
    || bestMatch(said, all, names, (x) => [x.subcategory]);
  if (!p) return { value: title(said) };
  const pc = catalog().categories.find((c) => c.id === p.category_id);
  return { value: p.name, also: pc ? { req_product_type: pc.name } : undefined };
}

const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  "ஒன்று": 1, "ஒண்ணு": 1, "இரண்டு": 2, "ரெண்டு": 2, "மூன்று": 3, "மூணு": 3, "நான்கு": 4, "நாலு": 4, "ஐந்து": 5, "அஞ்சு": 5, "ஆறு": 6,
  "ஏழு": 7, "எட்டு": 8, "ஒன்பது": 9, "ஒம்பது": 9, "பத்து": 10, "பதினொன்று": 11, "பன்னிரண்டு": 12 };

/** "eight by four feet" -> "8 x 4 ft", "18 millimetre" -> "18 mm" */
export function sizeFrom(text) {
  let t = strip(text, /^((the\s+)?size\s*(is|:)?\s*)/i).toLowerCase().replace(/(உ?க்கு|ஆல்)(?=\s|$)/g, " க்கு ");
  t = t.split(/\s+/).map((w) => (w in NUM_WORDS ? String(NUM_WORDS[w]) : w)).join(" ");
  t = t.replace(/(\d)\s*point\s*(\d)/g, "$1.$2")
    .replace(/(\d)\s*(?:multiplied by|by|into|cross|x|×|\*|க்கு)\s*(?=\d)/g, "$1 x ")
    .replace(/\b(feet|foot|ft)\b/g, "ft").replace(/அடி/g, "ft").replace(/\b(inches|inch)\b/g, "in").replace(/அங்குலம்/g, "in")
    .replace(/\b(millimet(er|re)s?)\b/g, "mm").replace(/\b(centimet(er|re)s?)\b/g, "cm")
    .replace(/(\d)\s*(ft|in|mm|cm)\b/g, "$1 $2").replace(/\s+/g, " ").trim();
  return t ? { value: t.slice(0, 60) } : { error: "Please say the size, for example 8 by 4 feet" };
}

const TAMIL_COLOURS = { "வெள்ளை": "White", "கருப்பு": "Black", "கறுப்பு": "Black", "சிவப்பு": "Red", "பச்சை": "Green", "நீலம்": "Blue",
  "மஞ்சள்": "Yellow", "பழுப்பு": "Brown", "சாம்பல்": "Grey", "ஆரஞ்சு": "Orange", "தேக்கு": "Teak", "இயற்கை": "Natural" };
function colourFrom(text, data = {}) {
  const t = strip(text, /^((the\s+)?(colou?r|shade|finish)\s*(is|:)?\s*)/i).split(" ").map((w) => TAMIL_COLOURS[w] || w).join(" ");
  if (!t) return { error: "Please say the colour" };
  if (hasTamil(t)) { // "வைட்" → White, "பிரவுன்" → Brown
    const c = colourChoices(data).map((x) => x.value).find((v) => soundsAlike(v, t) || v.split(" ").some((w) => soundsAlike(w, t)));
    return { value: c || toLatin(t).slice(0, 60) };
  }
  return { value: title(t).slice(0, 60) };
}

/** Tamil script → English letters (kept as it is when there is no Tamil). */
const latin = (t) => (hasTamil(t) ? toLatin(t) : t);

// ---------------------------------------------------------------- questions
const SKIP = /^(skip|no|none|nothing|nil|not available|n\/?a|no gst|illa|illai|venam|vendam|இல்லை|வேண்டாம்|next)$/i;
const KEEP = /^(next|ok|okay|correct|right|yes|fine|சரி)$/i;
const SAME = /^(same|same as (mobile|phone|billing|above)( number| address)?|same (number|address)|yes|ok|okay|athe|அதே|ஆமா|ஆம்)$/i;
const BACK = /^(back|go back|previous|பின்னால்)$/i;

// ---- numbers and estimate answers ("ten", "twenty five", "18 mm")
const NUMBER_WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  "ஒன்று": 1, "ஒண்ணு": 1, "இரண்டு": 2, "ரெண்டு": 2, "மூன்று": 3, "மூணு": 3, "நான்கு": 4, "நாலு": 4, "ஐந்து": 5, "அஞ்சு": 5, "ஆறு": 6,
  "ஏழு": 7, "எட்டு": 8, "ஒன்பது": 9, "பத்து": 10, "இருபது": 20, "நூறு": 100 };
/** "10" → 10, "ten" → 10, "twenty five" → 25, "two hundred" → 200, "2.5" → 2.5 (null when no number is heard) */
export function numberFrom(text) {
  const t = clean(text).toLowerCase();
  const m = t.match(/\d+(\.\d+)?/);
  if (m) return Number(m[0]);
  let total = 0, cur = 0, any = false;
  for (const w of t.split(/[\s-]+/)) {
    if (w in NUMBER_WORDS) { any = true; const v = NUMBER_WORDS[w]; if (v === 100) cur = (cur || 1) * 100; else cur += v; }
    else if (w === "thousand") { any = true; total += (cur || 1) * 1000; cur = 0; }
  }
  return any ? total + cur : null;
}
const variantsOf = (d) => productOf(d.req_product)?.variants || [];
const variantChoices = (d) => {
  const p = productOf(d.req_product);
  return p ? (p.variants || []).map((v) => ({ value: v.name, label: v.name, price: priceLabel(p, v.id), priceUnset: !rateOf(p, v.id).set })) : [];
};
function variantFrom(text, d) {
  const vs = variantsOf(d);
  const said = clean(text).toLowerCase().split(/\s+/).map((w) => (w in NUMBER_WORDS ? String(NUMBER_WORDS[w]) : w)).join(" "); // "eighteen mm" → "18 mm"
  const v = vs.find((x) => x.name.toLowerCase() === said) || bestMatch(said, vs, (x) => [x.name]);
  return v ? { value: v.name } : { error: "Please tap one of the types shown" };
}
function yesNo(text) {
  const l = clean(text).toLowerCase();
  // "No" first, anywhere: "okay, that's all" / "no, nothing more" / "that is it" all mean No
  if (/\b(no|nope|nothing|that'?s all|that is all|that'?s it|that is it|done|finish(ed)?|enough|no more)\b/.test(l) || /இல்லை|வேண்டாம்|போதும்/.test(l)) return { value: "No" };
  if (/^(yes|yeah|yep|ok|okay|sure|add|another|one more|more)\b/.test(l) || /^(ஆமா|ஆம்|சரி|வேண்டும்)/.test(l)) return { value: "Yes" };
  return { error: "Please say yes or no" };
}
const qtyFrom = (text) => { const n = numberFrom(text); return n > 0 ? { value: String(n) } : { error: "Please say the quantity as a number, for example 10" }; };

// The questions: the same steps as the manual New Estimate. Every question must be answered (no Skip).
// when(d): asked only if it applies to the chosen product; estimate: only in New Estimate.
const STEPS = [
  { key: "name", label: "Name", q: "What is the customer's name?", ta: "வாடிக்கையாளர் பெயர் என்ன?", required: true,
    parse: (t) => { const v = title(latin(strip(t, /^((the\s+)?(customer|client|his|her|my)\s*)?(name)?\s*(is|:)?\s+/i))); return v.length >= 2 ? { value: v } : { error: "The name is too short" }; } },
  { key: "phone", label: "Mobile", q: "What is the mobile number?", ta: "கைபேசி எண் என்ன?", required: true, numeric: true, digits: "phone", parse: phoneFrom },
  { key: "address", label: "Address", section: "Address", q: "What is the address? Say the door number and street.", ta: "முகவரி என்ன? கதவு எண், தெரு சொல்லுங்கள்.", required: true, long: true,
    parse: (t) => { const v = latin(strip(t, /^(the\s+)?(billing\s+)?address\s*(is|:)?\s+/i)); return v.length >= 3 ? { value: v } : { error: "Please say the address" }; } },
  { key: "city", label: "City / Town", section: "Address", q: "Which city or town?", ta: "எந்த ஊர்?", required: true,
    parse: (t) => {
      const said = strip(t, /^(the\s+)?(city|town)\s*(is|:)?\s+/i);
      const cities = vocabulary("city"); // the shop's own cities: Tamil by sound ("மதுரை" → Madurai), English as spelled
      const known = hasTamil(said) ? closestBySound(said, cities) : cities.find((c) => c.toLowerCase() === said.toLowerCase());
      const v = known || title(latin(said));
      return v.length >= 2 ? { value: v } : { error: "Please say the city or town" };
    } },
  { key: "req_product_type", label: "Product type", section: "Product", q: "What type of product does the customer need? Tap a picture, or say it.",
    ta: "என்ன வகை பொருள் வேண்டும்? படத்தைத் தொடுங்கள்.", required: true, picker: "art", choices: categoryChoices, parse: productTypeFrom },
  { key: "req_product", label: "Product", section: "Product", multi: true, q: "Which models? Tap every picture the customer wants, then Next. Or say the product name.",
    ta: "எந்த மாடல்கள்? வேண்டிய எல்லா படங்களையும் தொடுங்கள், பிறகு Next.",
    required: true, picker: "art", choices: productChoices, parse: productFrom },
  { key: "req_size", label: "Size", section: "Product", q: "What size? Tap a size, or say it, for example 8 by 4 feet.", ta: "என்ன அளவு? உதாரணம்: 8 க்கு 4 அடி.",
    required: true, when: (d) => sizeChoices(d).length > 0, picker: "size", choices: sizeChoices, parse: sizeFrom },
  { key: "req_colour", label: "Colour", section: "Product", q: "Which colour? Tap a colour, or say it.", ta: "என்ன நிறம்? நிறத்தைத் தொடுங்கள்.",
    required: true, picker: "colour", choices: colourChoices, parse: colourFrom },
  { key: "est_variant", label: "Type / thickness", section: "Estimate", estimate: true, required: true, when: (d) => variantsOf(d).length > 0,
    q: "Which type or thickness? Each one has its own rate.", ta: "எந்த வகை அல்லது தடிமன்?", picker: "plain", choices: variantChoices, parse: variantFrom },
  { key: "est_qty", label: "Quantity", section: "Estimate", estimate: true, required: true, numeric: true,
    q: (d) => `How many ${productOf(d.req_product)?.unit || "pieces"}? Say the number.`, ta: "எத்தனை வேண்டும்? எண்ணைச் சொல்லுங்கள்.", parse: qtyFrom },
  { key: "more", label: "Another product?", section: "Product", required: true, picker: "plain",
    q: "Does the customer need another product? Say yes or no.", ta: "வேறு பொருள் வேண்டுமா? ஆமா அல்லது இல்லை என்று சொல்லுங்கள்.",
    choices: () => [{ value: "Yes", label: "Yes — add another product", ta: "ஆமா, இன்னொரு பொருள்" }, { value: "No", label: "No — that's all", ta: "இல்லை, போதும்" }],
    parse: yesNo },
];
/** The answers that belong to one product (asked again for each product). */
const PROD_KEYS = ["req_product_type", "req_product", "req_size", "req_colour", "est_variant", "est_qty"];

// ---------------------------------------------------------------- speech output
let voices = [];
const loadVoices = () => { try { voices = window.speechSynthesis?.getVoices() || []; } catch { voices = []; } };
if (window.speechSynthesis) { loadVoices(); window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices); }
/** The clearest installed voice for a language: exact language first, natural / online (neural) voices preferred. */
const pickVoice = (lang) => {
  const want = lang.toLowerCase();
  const score = (v) => {
    const l = String(v.lang || "").replace("_", "-").toLowerCase();
    let sc = l === want ? 100 : l.startsWith(want.slice(0, 2)) ? 40 : -1;
    if (sc < 0) return sc;
    if (/natural|neural|online/i.test(v.name)) sc += 30;
    if (/google/i.test(v.name)) sc += 20;
    if (!v.localService) sc += 5;
    return sc;
  };
  return voices.map((v) => [score(v), v]).filter(([sc]) => sc >= 0).sort((a, b) => b[0] - a[0])[0]?.[1];
};
/** "9876543210" read as "9 8 7 6 5, 4 3 2 1 0" so every digit is clear. */
const sayDigits = (d) => String(d).replace(/\D/g, "").replace(/(\d{5})(?=\d)/g, "$1,").split("").map((c) => (c === "," ? "," : c)).join(" ").replace(/ ,/g, ",");

// ---------------------------------------------------------------- the wizard
/**
 * openVoiceCustomer({ initial, onSaved(customer), onClose(), mode, onEstimate(answers), onForm(answers) })
 * mode "customer" (default): ends with a summary and saves the customer → onSaved(customer).
 * mode "estimate" (New Estimate): also asks type/thickness and quantity, then hands every answer to onEstimate
 * (the New Estimate page shows the price and saves). onForm(answers): "Use the form instead" in that page.
 */
export function openVoiceCustomer({ initial = {}, onSaved, onClose, mode = "customer", onEstimate, onForm } = {}) {
  const estimateMode = mode === "estimate";
  loadMemory(); // what the shop has taught the voice assistant so far (corrections, its own words)
  { // the pictures and Price List rates come from the catalogue: fetch a fresh copy (prices may have changed)
    const hadCatalog = !!store.catalog;
    api.get("/api/catalog").then((c) => {
      store.catalog = c;
      if (!hadCatalog && !closed && STEPS[i]?.picker && box.querySelector("[data-mic]") && !box.querySelector(".pick")) show(i, { speak: false }); // reached a picture question before it loaded
    }).catch(() => {});
  }
  const data = { state: "Tamil Nadu" };
  // keeps typed extras (email…); the products are always asked here, one after another
  Object.entries(initial).forEach(([k, v]) => { if (v != null && v !== "" && typeof v !== "boolean" && !k.startsWith("req_")) data[k] = String(v); });
  const products = []; // finished products: { req_product_type, req_product, req_size, req_colour, est_variant, est_qty }
  let queue = [];      // models ticked together on the model question, still waiting for their own questions
  let ticked = [];     // models ticked on the model question being shown
  let tickView = null; // redraws the ticks on that question
  // learning: what the engine heard on this question → compared with the answer finally accepted
  let lastHeard = null; // { step, heard, result, recalled }
  const heardLog = {};   // per question: what the engine heard and what was accepted — a later fix (Back / summary) teaches it
  const LEARNABLE = new Set(["name", "address", "city", "req_product_type", "req_product", "req_size", "req_colour", "est_variant"]);
  const normText = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  const currentProduct = () => Object.fromEntries(PROD_KEYS.map((k) => [k, data[k] || ""]));
  const hasCurrent = () => !!(data.req_product || data.req_product_type);
  const applies = (s) => (!s.estimate || estimateMode) && (!s.when || s.when(data));
  const nextIdx = (from) => { for (let k = from + 1; k < STEPS.length; k++) if (applies(STEPS[k])) return k; return -1; };
  const prevIdx = (from) => { for (let k = from - 1; k >= 0; k--) if (applies(STEPS[k])) return k; return 0; };
  const qOf = (s) => (typeof s.q === "function" ? s.q(data) : s.q);
  let lang = localStorage.getItem("stm_voice_lang") || "en-IN";
  let talk = localStorage.getItem("stm_voice_talk") !== "0";
  let i = 0, rec = null, closed = false, misses = 0, toSummary = false, handedOff = false, autoMic = speechSupported(), saving = false;
  let pending = null; // an unclear answer waiting for "yes": { value, also, heard }
  // prefilled values count as answered only when they are valid (e.g. 6 typed digits are not a mobile number)
  const answered = new Set(STEPS.filter((s) => s.key !== "state" && !PROD_KEYS.includes(s.key) && s.key !== "more" && initial[s.key]
    && !s.parse(String(initial[s.key]), data).error).map((s) => s.key));
  const clearProduct = () => PROD_KEYS.concat("more").forEach((k) => { delete data[k]; answered.delete(k); delete heardLog[k]; });

  const m = modal({
    title: `${icon("mic")} ${estimateMode ? "New estimate" : "New customer"} by voice <small class="ta" lang="ta" style="display:inline">குரல் மூலம்</small>`,
    size: "wide",
    body: `<div data-wiz></div>`,
    foot: `<button class="btn" data-form>${icon("edit")} Use the form instead</button><button class="btn" data-close>${icon("x")} Cancel</button>`,
    onClose: () => { closed = true; stopAll(); if (!handedOff) onClose && onClose(); },
  });
  const box = m.el.querySelector("[data-wiz]");
  m.el.querySelector("[data-form]").addEventListener("click", async () => {
    handedOff = true; m.close();
    const all = [...products, ...(hasCurrent() ? [currentProduct()] : [])];
    if (onForm) { onForm({ ...data, products: all }); return; }
    data.req_items = JSON.stringify(all.map(({ est_variant, est_qty, ...x }) => x));
    const { openCustomerModal } = await import("./pages/customers.js");
    openCustomerModal({ initial: { ...data }, onSaved, onClose });
  });

  let sayGen = 0; // speech still being read out; stopAll() makes its "then" void
  function stopAll() {
    sayGen++;
    if (rec) { const r = rec; rec = null; r.stop(); }
    try { window.speechSynthesis?.cancel(); } catch {}
  }

  function say(text, then) {
    const gen = ++sayGen;
    const done = (() => { let fired = false; return () => { if (fired || closed || gen !== sayGen) return; fired = true; clearTimeout(timer); then && then(); }; })();
    let timer = null;
    if (!talk || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") { setTimeout(done, 50); return; }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang; const v = pickVoice(lang); if (v) u.voice = v;
      u.rate = 0.92; u.pitch = 1; u.onend = done; u.onerror = done; // a little slower: clearer for everyone
      window.speechSynthesis.speak(u);
      timer = setTimeout(done, 2500 + text.length * 90); // some browsers never fire onend
    } catch { setTimeout(done, 50); }
  }
  // the Tamil question is spoken only if the device has a Tamil voice
  const spoken = (s, extra = "") => (lang === "ta-IN" && pickVoice("ta-IN") ? s.ta : qOf(s)) + extra;

  // ------------------------------------------------------------ one question
  function show(n, { speak = true, prefix = "" } = {}) {
    stopAll();
    const sameStep = n === i; // re-drawn (language / Speak), not a new question
    if (!sameStep) lastHeard = null;
    i = n; misses = 0; pending = null;
    const s = STEPS[i];
    const val = data[s.key] ?? "";
    const act = STEPS.filter(applies);
    const pos = Math.max(0, act.indexOf(s));
    const pct = Math.round((pos / act.length) * 100);
    const choices = s.choices ? s.choices(data) : [];
    box.innerHTML = `
      <div class="small muted" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span>Question ${pos + 1} of ${act.length}${PROD_KEYS.includes(s.key) || s.key === "more" ? ` · <b>Product ${products.length + 1}</b>${s.section === "Estimate" ? " · Estimate" : ""}`
          : s.section ? ` · <b>${esc(s.section)}</b>` : ""}</span>
        <span class="chips" role="group" aria-label="Voice language">
          <button class="chip sm ${lang === "en-IN" ? "on" : ""}" data-lang="en-IN">English</button>
          <button class="chip sm ${lang === "ta-IN" ? "on" : ""}" data-lang="ta-IN">தமிழ்</button>
          <button class="chip sm ${talk ? "on" : ""}" data-talk title="Read the questions aloud">${icon("chat")} Speak</button>
        </span></div>
      <div style="height:6px;border-radius:6px;background:var(--surface-3);margin:8px 0 16px;overflow:hidden"><div style="height:100%;width:${pct}%;background:var(--primary)"></div></div>
      <h2 style="margin:0 0 4px">${esc(qOf(s))}</h2>
      <div class="ta muted" lang="ta" style="margin-bottom:14px">${esc(s.ta)}</div>
      <button class="mic-big" data-mic aria-label="Speak the answer">${icon("mic")}</button>
      <div class="center small muted" data-status role="status">${speechSupported() ? "" : "Voice works in Chrome or Edge — type the answer below."}</div>
      ${lang === "ta-IN" && talk && !pickVoice("ta-IN") ? `<div class="warn-box small" style="margin-top:8px">${icon("info")}<div>This device has no <b>Tamil voice</b>, so questions are read out in English. Your Tamil answers are still understood.
        To hear Tamil: on Android, Settings → Text-to-speech → install Tamil; on Windows, Settings → Time &amp; language → Speech → add Tamil.</div></div>` : ""}
      ${s.picker ? pickerHTML(s.picker, choices, val) : ""}
      ${s.picker === "size" ? customSizeHTML(val) : ""}
      <div class="field" data-field="answer" style="margin-top:10px">
        <label for="vw-answer">${s.picker ? `Or say / type it <small class="muted">(anything not shown above)</small>` : `Answer <small class="muted">(you can also type or correct it)</small>`}</label>
        ${s.long ? `<textarea class="input" id="vw-answer" rows="2">${esc(val)}</textarea>`
          : `<input class="input" id="vw-answer" value="${esc(val)}" ${s.digits ? digitAttrs(s.digits) : s.numeric ? 'inputmode="numeric"' : ""} ${s.upper ? 'style="text-transform:uppercase"' : ""} autocomplete="off">`}
        <div class="field-error" data-err hidden></div>
      </div>
      <div class="btn-row" style="margin-top:12px">
        <button class="btn" data-back ${pos === 0 ? "disabled" : ""}>${icon("left")} Back</button>
        ${s.same ? `<button class="btn" data-same>${icon("check")} ${esc(s.sameLabel)}</button>` : ""}
        <button class="btn btn-primary btn-lg" data-next style="margin-left:auto">${toSummary ? "Done" : "Next"} ${icon("right")}</button>
      </div>`;
    const input = box.querySelector("#vw-answer");
    box.querySelector("[data-mic]").addEventListener("click", () => { if (rec) { stopAll(); setMic(false); } else { autoMic = true; misses = 0; listen(); } });
    box.querySelector("[data-back]").addEventListener("click", () => show(prevIdx(i)));
    box.querySelector("[data-same]")?.addEventListener("click", () => accept(s.same(data)));
    box.querySelector("[data-next]").addEventListener("click", () => {
      if (s.multi && ticked.length) { // the first ticked model now, the others after it
        if (ticked.length > 1) lastHeard = null;
        queue = ticked.slice(1);
        const first = ticked[0];
        ticked = [];
        return handle(first, true);
      }
      handle(input.value, true);
    });
    if (s.multi) { // several models at once: each tap ticks / unticks; Next goes on with all of them
      if (!sameStep) { // back on this question: the current model and the ones waiting come back ticked
        ticked = [...new Set([data.req_product, ...queue].filter(Boolean))];
        queue = [];
      }
      const showTicks = () => {
        box.querySelectorAll("[data-choice]").forEach((x) => x.setAttribute("aria-pressed", String(ticked.includes(x.dataset.choice))));
        const nb = box.querySelector("[data-next]");
        if (nb) nb.innerHTML = `${ticked.length ? `Next (${ticked.length})` : "Next"} ${icon("right")}`;
      };
      tickView = showTicks;
      showTicks();
      box.querySelectorAll("[data-choice]").forEach((b) => b.addEventListener("click", () => {
        const v = b.dataset.choice;
        ticked = ticked.includes(v) ? ticked.filter((x) => x !== v) : [...ticked, v];
        b.setAttribute("aria-pressed", String(ticked.includes(v)));
        stopAll(); setMic(false);
        status(ticked.length ? `✓ ${ticked.length} chosen: ${ticked.join(", ")} — tap more, or tap Next` : "Tap every model the customer wants, then Next.");
        showTicks();
      }));
    } else {
      box.querySelectorAll("[data-choice]").forEach((b) => b.addEventListener("click", () => {
        box.querySelectorAll("[data-choice]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        handle(b.dataset.choice, true);
      }));
    }
    box.querySelector("[data-own-size]")?.addEventListener("click", () => {
      const r = readCustomSize(box);
      if (r.error) return;
      box.querySelectorAll("[data-choice]").forEach((x) => x.setAttribute("aria-pressed", "false"));
      handle(r.value, true);
    });
    if (s.picker === "size") bindCustomSizeEnter(box);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); box.querySelector("[data-next]")?.click(); } });
    input.addEventListener("input", () => { if (rec) { stopAll(); setMic(false); status("Typing — press Next when done."); } });
    box.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => { lang = b.dataset.lang; localStorage.setItem("stm_voice_lang", lang); show(i); }));
    box.querySelector("[data-talk]").addEventListener("click", () => { talk = !talk; localStorage.setItem("stm_voice_talk", talk ? "1" : "0"); show(i, { speak: talk }); });
    if (window.innerWidth > 640 && !speechSupported()) input.focus();
    if (speak) ask(prefix); else if (autoMic) listen();
  }

  const shown = (s) => {
    const v = data[s.key];
    if (s.key === "delivery_address" && !v && answered.has(s.key)) return "Same as billing";
    return v ? String(v) : "—";
  };
  const status = (t) => { const el = box.querySelector("[data-status]"); if (el) el.textContent = t; };
  const setError = (t) => { const el = box.querySelector("[data-err]"); if (el) { el.textContent = t || ""; el.hidden = !t; } };
  const setMic = (on) => { const b = box.querySelector("[data-mic]"); if (b) { b.classList.toggle("live", on); b.innerHTML = icon(on ? "micOff" : "mic"); } };

  function ask(prefix = "") {
    status(talk ? "Asking…" : "");
    say(prefix + spoken(STEPS[i]), () => { if (autoMic) listen(); else status("Tap the mic and answer, or type."); });
  }

  function listen() {
    if (closed || rec || !speechSupported()) return;
    const s = STEPS[i], step = i;
    const input = box.querySelector("#vw-answer");
    const before = input.value;
    let failed = "";
    const choices = s.choices ? s.choices(data) : [];
    rec = startListening({
      lang: s.lang || lang, continuous: false,
      silenceMs: s.long ? 2000 : 0, // an address: keep listening through short pauses
      // likely words: the names on screen, the shop's own names / cities, and answers learned for this question
      phrases: [...choices.map((c) => c.label), ...vocabulary(s.key)].slice(0, 300),
      onText: (fin, interim) => { if (step === i) input.value = clean([fin, interim].filter(Boolean).join(" ")) || before; },
      onError: (msg) => { failed = msg; },
      onEnd: (fin, alts) => {
        if (closed || step !== i || !rec) return; // stopped on purpose or moved on
        rec = null; setMic(false);
        if (clean(fin)) { misses = 0; handle(fin, false, alts || []); return; }
        input.value = before;
        if (/denied|not found|internet/i.test(failed)) { autoMic = false; status(failed); toast(failed, "err"); return; }
        if (++misses < 2) { status("I did not hear anything."); say("Sorry, I did not hear. " + spoken(s), listen); }
        else status("Tap the mic and answer, or type the answer and press Next.");
      },
    });
    if (rec) { setMic(true); status("Listening… speak now"); }
  }

  // ------------------------------------------------------------ understand an answer
  /** Of the engine's guesses (best first), the one that fits this question: a guess naming one of the choices on
   * screen, else the first guess the question can understand (e.g. 10 digits for a mobile number). */
  function bestGuess(s, alts) {
    const list = alts.filter((a) => clean(a.text));
    if (list.length < 2) return list[0] || null;
    const choices = s.choices ? s.choices(data) : [];
    const norm = (x) => clean(x).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
    const exact = list.find((a) => choices.some((c) => norm(c.label) === norm(a.text) || norm(c.value) === norm(a.text)));
    if (exact) return exact;
    return list.find((a) => !s.parse(clean(a.text), data).error) || list[0];
  }
  const YES = /^(yes|yeah|yep|correct|right|ok|okay|sure|fine|ஆமா|ஆம்|சரி|correct\s*(ah|a)?)$/i;
  const NO = /^(no|nope|wrong|not correct|இல்லை|தப்பு)$/i;
  const LOW = 0.55; // below this the engine itself is unsure

  function handle(raw, typed = false, alts = []) {
    const s = STEPS[i];
    let conf = 0;
    if (!typed && alts.length) { const g = bestGuess(s, alts); if (g) { raw = g.text; conf = g.confidence || 0; } }
    let t = clean(raw);
    if (!typed && t && LEARNABLE.has(s.key) && !pending) { // (a "yes" to "did I hear that right?" is not an answer)
      const memo = recall(s.key, t); // corrected before by someone in the shop → that is what it means
      lastHeard = { step: i, heard: t, result: null, recalled: !!memo };
      if (memo) { t = memo; conf = 0; }
    }
    const l = t.toLowerCase();
    setError("");
    // answering "did I hear that right?"
    if (pending && !typed) {
      const p = pending; pending = null;
      if (YES.test(l)) return accept(p.value, p.also);
      if (NO.test(l)) { status("Please say it again."); return say(lang === "ta-IN" && pickVoice("ta-IN") ? "மீண்டும் சொல்லுங்கள்." : "Please say it again.", listen); }
    }
    if (!typed && BACK.test(l)) return show(prevIdx(i));
    if (s.key === "more") { const r = s.parse(t, data); return r.error ? retry(r.error) : accept(r.value); }
    if (s.multi && !typed && ticked.length && t) { // spoken while ticking: add it to the ticks
      const r = s.parse(t, data);
      if (r.error) return retry(r.error);
      if (!ticked.includes(r.value)) ticked.push(r.value);
      tickView && tickView();
      return status(`✓ ${ticked.length} chosen: ${ticked.join(", ")} — tap more, or tap Next`);
    }
    if (s.same && !typed && SAME.test(l)) return accept(s.same(data));
    if (KEEP.test(l) && data[s.key] && !typed) return accept(data[s.key]);
    if (!t || (!typed && SKIP.test(l))) {
      if (s.required) { return retry(`${s.label} is needed`); }
      return accept(s.skipValue ?? "");
    }
    const r = s.parse(t, data);
    if (lastHeard && lastHeard.step === i && !typed) lastHeard.result = r.error ? null : r.value;
    if (r.error) return retry(r.error);
    // the engine was unsure: read it back and wait for "yes" (pictures tapped or typed answers need no check)
    if (!typed && conf > 0 && conf < LOW && !s.picker) {
      pending = { value: r.value, also: r.also };
      const input = box.querySelector("#vw-answer"); if (input) input.value = r.value;
      const heard = s.digits === "phone" ? sayDigits(r.value) : r.value;
      status(`I heard “${r.value}”. Say yes, or say it again. You can also correct it and press Next.`);
      return say(lang === "ta-IN" && pickVoice("ta-IN") ? `${heard}. சரியா? ஆமா என்று சொல்லுங்கள்.` : `I heard ${heard}. Is that right? Say yes, or say it again.`, listen);
    }
    accept(r.value, r.also);
  }

  function retry(msg) {
    setError(msg);
    status(msg);
    if (autoMic && speechSupported()) say(msg + ". " + spoken(STEPS[i]), listen);
  }

  function accept(value, also) {
    const s = STEPS[i];
    stopAll(); setMic(false);
    const command = (h) => SKIP.test(h) || KEEP.test(h) || BACK.test(h) || YES.test(h) || NO.test(h); // "no", "skip", "back"… are not answers
    if (lastHeard && lastHeard.step === i && LEARNABLE.has(s.key) && value && !command(lastHeard.heard)) {
      const corrected = normText(value) !== normText(lastHeard.result || "");
      if (corrected || lastHeard.recalled) learn(s.key, lastHeard.heard, value, lang); // new correction, or a used one counts up
      heardLog[s.key] = { heard: lastHeard.heard, result: value };
    } else if (LEARNABLE.has(s.key) && value && heardLog[s.key] && normText(heardLog[s.key].result) !== normText(value)) {
      learn(s.key, heardLog[s.key].heard, value, lang); // corrected later by typing / tapping (after Back, or from the summary)
      delete heardLog[s.key];
    }
    lastHeard = null;
    const changed = data[s.key] !== (value ?? "");
    data[s.key] = value ?? "";
    answered.add(s.key);
    for (const [k, v] of Object.entries(also || {})) if (v && !data[k]) { data[k] = v; answered.add(k); }
    const forget = (...keys) => keys.forEach((k) => { delete data[k]; answered.delete(k); });
    if (changed && s.key === "req_product_type" && productOf(data.req_product) && categoryOf(data.req_product_type)?.id !== productOf(data.req_product).category_id) {
      forget("req_product", "req_size", "est_variant");
    }
    if (changed && s.key === "req_product") forget("req_size", "est_variant");
    const input = box.querySelector("#vw-answer");
    if (input) input.value = data[s.key];
    status(`✓ ${s.label}: ${shown(s)}`);
    const go = () => {
      if (closed) return;
      if (s.key === "more") {
        const more = data.more === "Yes";
        delete data.more; answered.delete("more");
        if (!more) return finish();
        products.push(currentProduct());
        clearProduct();
        const ta = lang === "ta-IN" && pickVoice("ta-IN");
        return show(STEPS.findIndex((x) => x.key === "req_product_type"), { prefix: talk ? (ta ? "சரி, அடுத்த பொருள். " : "Okay, the next product. ") : "" });
      }
      if (toSummary) return summary();
      const n = nextIdx(i);
      if (queue.length && STEPS[n]?.key === "more") { // the next ticked model
        const back = readBack(s); // before the answers are cleared
        products.push(currentProduct());
        clearProduct();
        const r = productFrom(queue.shift(), data);
        data.req_product = r.value;
        if (r.also?.req_product_type) data.req_product_type = r.also.req_product_type;
        answered.add("req_product"); answered.add("req_product_type");
        const ta = lang === "ta-IN" && pickVoice("ta-IN");
        const k = nextIdx(STEPS.findIndex((x) => x.key === "req_product"));
        return show(k, { prefix: talk ? `${back}${ta ? "அடுத்து" : "Next"}: ${data.req_product}. ` : "" });
      }
      if (n < 0) finish(); else show(n, { prefix: readBack(s) });
    };
    setTimeout(go, 450);
  }

  /** "Mobile: 9 8 7 6 5, 4 3 2 1 0. " — spoken before the next question so a mistake is noticed at once. */
  function readBack(s) {
    const v = data[s.key];
    if (!talk || !v) return "";
    const said = s.digits === "phone" ? sayDigits(v) : s.key === "est_qty" ? `${v} ${productOf(data.req_product)?.unit || ""}` : v;
    return lang === "ta-IN" && pickVoice("ta-IN") ? `சரி, ${said}. ` : `${s.label}: ${said}. `;
  }

  // ------------------------------------------------------------ confirm and save
  function finish() {
    if (hasCurrent()) { // the product being asked about joins the list once all its questions are answered
      const missing = STEPS.find((s) => PROD_KEYS.includes(s.key) && applies(s) && s.required && !data[s.key]);
      if (missing) return show(STEPS.indexOf(missing));
      products.push(currentProduct());
      clearProduct();
    }
    const missing = STEPS.find((s) => !PROD_KEYS.includes(s.key) && s.key !== "more" && applies(s) && s.required && !data[s.key]);
    if (missing) return show(STEPS.indexOf(missing));
    if (!products.length) return show(STEPS.findIndex((x) => x.key === "req_product_type"));
    if (!estimateMode) return summary();
    stopAll();
    say(lang === "ta-IN" && pickVoice("ta-IN") ? "மதிப்பீடு தயார்." : "Here is the estimate. Please check it and tap Save customer and estimate.");
    handedOff = true;
    m.close();
    onEstimate && onEstimate({ ...data, products: products.map((x) => ({ ...x })) });
  }
  const productText = (x) => [x.req_product || x.req_product_type, x.req_size, x.req_colour].filter(Boolean).join(" · ");

  function summary() {
    stopAll();
    toSummary = true;
    box.innerHTML = `
      <h2 style="margin:0 0 4px">Is it OK to add this customer?</h2>
      <div class="ta muted" lang="ta" style="margin-bottom:12px">இந்த வாடிக்கையாளரைச் சேர்க்கலாமா?</div>
      <div class="card" style="padding:12px 14px"><dl class="kv" style="margin:0">
        ${STEPS.map((s, k) => !applies(s) || PROD_KEYS.includes(s.key) || s.key === "more" ? "" : `<dt>${esc(s.label)}</dt><dd style="display:flex;gap:8px;align-items:center;justify-content:space-between">
          <span data-v="${s.key}">${esc(shown(s))}</span>
          <button class="btn btn-ghost btn-icon btn-sm" data-edit="${k}" aria-label="Change ${esc(s.label)}" title="Change">${icon("edit")}</button></dd>`).join("")}
        <dt>Products (${products.length})</dt><dd><div class="stack" style="gap:6px">
          ${products.map((x, k) => `<div style="display:flex;gap:8px;align-items:center;justify-content:space-between"><span>${k + 1}. ${esc(productText(x))}</span>
            <button class="btn btn-ghost btn-icon btn-sm" data-rm="${k}" aria-label="Remove ${esc(x.req_product)}" title="Remove" ${products.length < 2 ? "disabled" : ""}>${icon("x")}</button></div>`).join("")}
          <button class="btn btn-sm" data-add-product style="justify-self:start">${icon("plus")} Add another product</button></div></dd>
      </dl></div>
      <div class="field-error" data-err hidden style="margin-top:8px"></div>
      <div style="display:flex;gap:16px;justify-content:center;margin-top:18px">
        <button class="btn btn-lg btn-danger" data-no style="min-width:140px" aria-label="Cancel, do not add">${icon("x")} Cancel</button>
        <button class="btn btn-lg btn-primary" data-yes style="min-width:180px" aria-label="Yes, add this customer">${icon("check")} Add customer</button>
      </div>`;
    box.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => show(Number(b.dataset.edit))));
    box.querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", () => { products.splice(Number(b.dataset.rm), 1); summary(); }));
    box.querySelector("[data-add-product]").addEventListener("click", () => { toSummary = false; show(STEPS.findIndex((x) => x.key === "req_product_type")); });
    box.querySelector("[data-no]").addEventListener("click", () => { m.close(); toast("Customer not added", ""); });
    box.querySelector("[data-yes]").addEventListener("click", save);
    say(lang === "ta-IN" && pickVoice("ta-IN") ? "விவரங்களைச் சரிபார்க்கவும். இந்த வாடிக்கையாளரைச் சேர்க்கலாமா?" : "Please check the details. Is it OK to add this customer?");
  }

  async function save() {
    if (saving) return;
    saving = true;
    const yes = box.querySelector("[data-yes]");
    if (yes) { yes.disabled = true; yes.innerHTML = `${icon("check")} Saving…`; }
    const body = Object.fromEntries(Object.entries(data).filter(([k]) => !PROD_KEYS.includes(k) && k !== "more").map(([k, v]) => [k, v || ""]));
    body.req_items = products.map(({ est_variant, est_qty, ...x }) => x); // every product asked for (the first also fills req_*)
    Object.assign(body, body.req_items[0] || {});
    body.state = body.state || "Tamil Nadu";
    try {
      const r = await api.post("/api/customers", body);
      const c = r.customer;
      toast(r.same_name_count ? `Customer added with new ID ${c.code} · ${r.same_name_count} other customer${r.same_name_count > 1 ? "s have" : " has"} the same name` : `Customer added · ${c.code}`, "ok");
      onSaved && onSaved(c);
      setTimeout(() => m.close(), 0);
    } catch (e) {
      saving = false;
      if (e.code === "duplicate_customer" && e.field === "phone") {
        try {
          const { customer } = await api.get("/api/customers/lookup" + qs({ phone: body.phone }));
          if (customer) {
            const ok = await confirmDialog({ title: "Customer already exists", message: `<b>${esc(customer.name)}</b> (${esc(customer.code)}) already has this mobile number. Use this customer?`, ok: "Use this customer" });
            if (ok) {
              const full = await api.get(`/api/customers/${customer.id}`).then((x) => x.customer).catch(() => customer);
              onSaved && onSaved(full); m.close(); return;
            }
          }
        } catch {}
      }
      const k = STEPS.findIndex((s) => s.key === e.field);
      if (k >= 0) { show(k, { prefix: e.message + ". " }); setError(e.message); }
      else { setError(e.message || "Could not save"); toast(e.message || "Could not save", "err"); if (yes) { yes.disabled = false; yes.innerHTML = `${icon("check")} Add customer`; } }
    }
  }

  // start: first unanswered question (all of them when nothing was given)
  const first = STEPS.findIndex((s) => applies(s) && !answered.has(s.key));
  show(first < 0 ? STEPS.findIndex((x) => x.key === "req_product_type") : first);
  return m;
}
