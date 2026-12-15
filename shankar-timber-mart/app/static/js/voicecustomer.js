// Voice-guided "New customer" / "New estimate": asks one question at a time (spoken aloud + on screen), listens to the
// answer, fills it in and moves on. It understands more than the question asked: "Ravi Kumar from Madurai, 98422 12578,
// needs 10 sheets of 18 mm commercial ply 8 by 4" fills every one of those answers and skips their questions.
// Commands work at any time: "go back", "repeat", "change the mobile number", "start again", "stop", "help".
// Ends with a summary (New customer) or the priced estimate (New Estimate). Typing and tapping pictures always work too.
// The understanding itself is in voicebrain.js (tested on its own: node tests/voice_brain_test.mjs).
import { api, qs } from "./api.js";
import { icon } from "./icons.js";
import { speechSupported, startListening } from "./assistant.js";
import { confirmDialog, digitAttrs, esc, modal, store, toast } from "./ui.js";
import { bindCustomSizeEnter, catalog, categoryChoices, categoryOf, colourChoices, customSizeHTML, pickerHTML, priceLabel, productCategories,
  productChoices, productOf, rateOf, readCustomSize, sizeChoices } from "./reqpicker.js";
import { hasTamil, soundsAlike, toLatin } from "./tamil.js";
import * as brain from "./voicebrain.js";
import { learn, loadMemory, recall, vocabulary } from "./voicelearn.js";
import { bothLanguages } from "./mic.js";
import { pickVoice, utterance } from "./voiceout.js";

// ---------------------------------------------------------------- spoken-text helpers (exported for reuse/tests)
const DIGIT_WORDS = { zero: 0, oh: 0, o: 0, one: 1, won: 1, two: 2, to: 2, too: 2, three: 3, tree: 3, four: 4, for: 4, five: 5,
  six: 6, seven: 7, eight: 8, ate: 8, nine: 9 };
/** "nine eight double four 3 2 1 0 9 9" -> "9844321099" (English or Tamil, "ninety eight" too) */
export const spokenDigits = (text) => brain.phoneDigits(text);

const clean = (t) => String(t || "").replace(/\s+/g, " ").trim().replace(/[.!?,]+$/, "");
const title = (t) => t.split(" ").map((w) => (/^[a-z]/i.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
const strip = (t, re) => clean(clean(t).replace(re, ""));
/** Tamil script → English letters (kept as it is when there is no Tamil). */
const latin = (t) => (hasTamil(t) ? toLatin(t) : t);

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
const stem = (w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
const words = (t) => norm(t).split(" ").filter((w) => w.length >= 2 && !STOP.has(w)).map(stem);
const sameWord = (a, b) => a === b || (a.length >= 3 && b.startsWith(a)) || (b.length >= 3 && a.startsWith(b))
  || ((hasTamil(a) || hasTamil(b)) && soundsAlike(a, b));
/** Best catalogue entry for what was said, or null when nothing (or more than one equally) matches. */
export function bestMatch(text, items, names, extra = () => []) {
  const said = words(text);
  if (!said.length) return null;
  let best = null, top = 0, tie = false;
  for (const it of items) {
    const nameSets = names(it).filter(Boolean).map(words).filter((w) => w.length);
    if (!nameSets.length) continue;
    if (nameSets.some((w) => w.join(" ") === said.join(" "))) return it;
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

const catName = (p) => catalog().categories.find((c) => c.id === p.category_id)?.name || "";
const sizesFor = (p) => sizeChoices({ req_product: p.name, req_product_type: catName(p) });
const brainCtx = (extra = {}) => ({ catalog: catalog(), sizesFor, known: { name: vocabulary("name"), city: vocabulary("city") }, ...extra });
const productsHint = () => catalog().products.flatMap((p) => [p.name, ...String(p.keywords || "").split(/\s+/).filter((w) => w.length > 3)]);
const listOr = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);
/** Shorter names to say aloud: "Commercial Plywood, Waterproof Plywood" → "Commercial, Waterproof" */
function shortNames(names) {
  const toks = names.map((n) => n.split(" "));
  const last = toks.every((t) => t.length > 1 && t[t.length - 1] === toks[0][toks[0].length - 1]) ? toks[0][toks[0].length - 1] : "";
  return names.map((n) => (last ? n.slice(0, -last.length).trim() : n));
}
const productDetails = (x) => Object.fromEntries(["req_product_type", "req_product", "req_size", "req_colour", "est_variant", "est_qty", "thickness"]
  .filter((k) => x[k]).map((k) => [k, x[k]]));

function productTypeFrom(text, data, o = {}) {
  const said = clean(text);
  if (!said) return { error: "Please say the type of product" };
  const x = brain.parseProductLine(said, brainCtx());
  if (x.req_product_type) {
    const { req_product_type, candidates, ...also } = productDetails(x);
    return { value: req_product_type, also, candidates: x.candidates };
  }
  if (o.typed) return { value: title(latin(said)) }; // typed: whatever the customer asks for
  return { error: `I could not find “${said}”. Tap a picture, or say ${listOr(productCategories().map((c) => c.name.replace(/\s*\(.*\)$/, "")))}` };
}

function productFrom(text, data, o = {}) {
  const said = clean(text);
  if (!said) return { error: "Please say the product name" };
  const x = brain.parseProductLine(said, brainCtx({ categoryName: data.req_product_type }));
  if (x.req_product) { const { req_product, ...also } = productDetails(x); return { value: req_product, also }; }
  if (o.typed) { // typed or tapped: a product name not in the pictures is kept as written
    const p = productOf(said);
    return p ? { value: p.name, also: { req_product_type: catName(p) } } : { value: title(latin(said)) };
  }
  const c = x.candidates || [];
  if (c.length > 1) {
    const say = shortNames(c).slice(0, 4);
    return { error: `Which one? ${listOr(c.length > 4 ? [...say, "another one"] : say)}. Tap the picture or say the name`, ask: true, candidates: c };
  }
  return { error: `I could not find “${said}” in the price list. Tap the picture, or say the name again` };
}

/** "eight by four feet" -> "8 x 4 ft" (snapped to a size shown for the product) */
export const sizeFrom = (text, data = {}) => brain.parseSize(text, { choices: sizeChoices(data) });
const colourFrom = (text, data = {}) => brain.parseColour(text, { choices: colourChoices(data) });

// ---------------------------------------------------------------- questions
const SKIP = /^(skip|no|none|nothing|nil|not available|n\/?a|no gst|illa|illai|venam|vendam|இல்லை|வேண்டாம்|next)$/i;
const KEEP = /^(next|ok|okay|correct|right|yes|fine|சரி)$/i;
const DONE_TICKING = /^(?:that'?s all|thats it|that is all|done|finish(?:ed)?|enough|ok|okay|ok next|no more|nothing else|pothum|podhum|அவ்வளவு ?தான்|போதும்|முடிஞ்சது|சரி|ஓகே)$/i;
const SAME = /^(same|same as (mobile|phone|billing|above)( number| address)?|same (number|address)|yes|ok|okay|athe|அதே|ஆமா|ஆம்)$/i;

/** "10" → 10, "ten" → 10, "twenty five" → 25, "இருபத்தஞ்சு" → 25 (null when no number is heard) */
export const numberFrom = (text) => brain.numberFrom(text);
const variantsOf = (d) => productOf(d.req_product)?.variants || [];
const variantChoices = (d) => {
  const p = productOf(d.req_product);
  return p ? (p.variants || []).map((v) => ({ value: v.name, label: v.name, price: priceLabel(p, v.id), priceUnset: !rateOf(p, v.id).set })) : [];
};
const variantFrom = (text, d) => brain.parseVariant(text, { variants: variantsOf(d) });
const plural = (u) => (/(s|nos|pcs)$/i.test(u) ? u : `${u}s`); // sheet → sheets
const qtyFrom = (text) => brain.parseQty(text);
const yesNo = (text) => brain.parseYesNo(text);

// The questions: the same steps as the manual New Estimate. Every question must be answered (no Skip).
// when(d): asked only if it applies to the chosen product; estimate: only in New Estimate.
// listen: how long to keep listening (silenceMs) and when the answer is complete (doneWhen).
const STEPS = [
  { key: "name", label: "Name", q: "What is the customer's name?", ta: "வாடிக்கையாளர் பெயர் என்ன?", required: true, listen: { silenceMs: 1500 }, hints: () => brain.HINT_NAMES,
    parse: (t, d, o = {}) => brain.parseName(t, { known: vocabulary("name"), typed: o.typed }) },
  { key: "phone", label: "Mobile", q: "What is the mobile number?", ta: "கைபேசி எண் என்ன?", required: true, numeric: true, digits: "phone",
    listen: { silenceMs: 2000, keepAlive: true, doneWhen: (t, o) => !!brain.parsePhone(t, o).value },
    parse: (t, d, o = {}) => brain.parsePhone(t, { partial: o.partial || "" }) },
  { key: "city", label: "City / Town", section: "Place", q: "Which city or town?", ta: "எந்த ஊர்?", required: true, hints: () => brain.HINT_PLACES,
    parse: (t) => brain.parseCity(t, { known: vocabulary("city") }) },
  { key: "req_product_type", label: "Product type", section: "Product", q: "What type of product does the customer need? Tap a picture, or say it.",
    ta: "என்ன வகை பொருள் வேண்டும்? படத்தைத் தொடுங்கள்.", required: true, picker: "art", choices: categoryChoices, parse: productTypeFrom, listen: { silenceMs: 1400 } },
  { key: "req_product", label: "Product", section: "Product", q: "Which model? Tap the picture, or say the product name.",
    ta: "எந்த மாடல்? படத்தைத் தொடுங்கள், அல்லது பெயரைச் சொல்லுங்கள்.",
    required: true, picker: "art", choices: productChoices, parse: productFrom, listen: { silenceMs: 1200 } },
  { key: "req_size", label: "Size", section: "Product", q: "What size? Tap a size, or say it, for example 8 by 4 feet.", ta: "என்ன அளவு? உதாரணம்: 8 க்கு 4 அடி.",
    required: true, when: (d) => sizeChoices(d).length > 0, picker: "size", choices: sizeChoices, parse: (t, d) => sizeFrom(t, d) },
  { key: "req_colour", label: "Colour", section: "Product", q: "Which colour? Tap a colour, or say it.", ta: "என்ன நிறம்? நிறத்தைத் தொடுங்கள்.",
    required: true, picker: "colour", choices: colourChoices, parse: colourFrom },
  { key: "est_variant", label: "Type / thickness", section: "Estimate", estimate: true, required: true, when: (d) => variantsOf(d).length > 0,
    q: "Which type or thickness? Each one has its own rate.", ta: "எந்த வகை அல்லது தடிமன்?", picker: "plain", choices: variantChoices, parse: variantFrom },
  { key: "est_qty", label: "Quantity", section: "Estimate", estimate: true, required: true, numeric: true,
    q: (d) => `How many ${plural(productOf(d.req_product)?.unit || "piece")}? Say the number.`, ta: "எத்தனை வேண்டும்? எண்ணைச் சொல்லுங்கள்.", parse: qtyFrom },
  { key: "more", label: "Another product?", section: "Product", required: true, picker: "plain",
    q: "Does the customer need another product? Say yes or no.", ta: "வேறு பொருள் வேண்டுமா? ஆமா அல்லது இல்லை என்று சொல்லுங்கள்.",
    choices: () => [{ value: "Yes", label: "Yes — add another product", ta: "ஆமா, இன்னொரு பொருள்" }, { value: "No", label: "No — that's all", ta: "இல்லை, போதும்" }],
    parse: yesNo },
];
/** The answers that belong to one product (asked again for each product). */
const PROD_KEYS = ["req_product_type", "req_product", "req_size", "req_colour", "est_variant", "est_qty"];
const CUSTOMER_KEYS = ["name", "phone", "city"];
const HELP = "You can answer, or say: go back, repeat, change the mobile number, change the size, start again, or stop.";
const HELP_TA = "பதில் சொல்லுங்கள். அல்லது: பின்னால், மறுபடியும், நம்பர் மாத்து, நிறுத்து.";

// ---------------------------------------------------------------- speech output
// (the voice — Indian English / Tamil first — and how numbers are read: voiceout.js)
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
  let queue = [];      // products still to ask about: ticked together on the model question, or said in one sentence
  let ticked = [];     // models ticked on the model question being shown
  let tickView = null; // redraws the ticks on that question
  // learning: what the engine heard on this question → compared with the answer finally accepted
  let lastHeard = null; // { step, heard, result, recalled }
  const heardLog = {};   // per question: what the engine heard and what was accepted — a later fix (Back / summary) teaches it
  const LEARNABLE = new Set(["name", "city", "req_product_type", "req_product", "req_size", "req_colour", "est_variant"]);
  const autoFilled = new Set(); // answers picked out of a longer sentence: their questions are skipped (Back still shows them)
  let phonePartial = "", partTries = 0; // digits of a mobile number said in two goes
  let carry = {};               // said before the product was known ("18 mm plywood" → 18 mm once the product is chosen)
  let nextSay = "";             // said before the next question ("Which plywood? Commercial, Waterproof…")
  let resume = false;           // after "change the mobile number": back to the first question still open
  const normText = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  const currentProduct = () => Object.fromEntries(PROD_KEYS.map((k) => [k, data[k] || ""]));
  const hasCurrent = () => !!(data.req_product || data.req_product_type);
  const applies = (s) => (!s.estimate || estimateMode) && (!s.when || s.when(data));
  const skipped = (s) => autoFilled.has(s.key) && !!data[s.key] && s.key !== "more";
  const nextIdx = (from) => { for (let k = from + 1; k < STEPS.length; k++) if (applies(STEPS[k]) && !skipped(STEPS[k])) return k; return -1; };
  const prevIdx = (from) => { for (let k = from - 1; k >= 0; k--) if (applies(STEPS[k])) return k; return 0; };
  const stepOf = (key) => STEPS.findIndex((x) => x.key === key);
  const qOf = (s) => (typeof s.q === "function" ? s.q(data) : s.q);
  let lang = localStorage.getItem("stm_voice_lang") || "en-IN";
  let talk = localStorage.getItem("stm_voice_talk") !== "0";
  let i = 0, rec = null, closed = false, misses = 0, toSummary = false, handedOff = false, autoMic = speechSupported(), saving = false;
  let pending = null; // an unclear answer waiting for "yes": { value, also }
  // prefilled values count as answered only when they are valid (e.g. 6 typed digits are not a mobile number)
  const answered = new Set(STEPS.filter((s) => s.key !== "state" && !PROD_KEYS.includes(s.key) && s.key !== "more" && initial[s.key]
    && !s.parse(String(initial[s.key]), data, { typed: true }).error).map((s) => s.key));
  const clearProduct = () => { carry = {}; PROD_KEYS.concat("more").forEach((k) => { delete data[k]; answered.delete(k); delete heardLog[k]; autoFilled.delete(k); }); };
  const ta = () => lang === "ta-IN" && !!pickVoice("ta-IN");
  const qtyText = (v) => { const u = productOf(data.req_product)?.unit || ""; return `${v} ${Number(v) === 1 ? u : plural(u)}`.trim(); };

  /** Puts one product's details in (said in a sentence, or ticked): the questions already answered are skipped. */
  function applyProduct(x) {
    if (typeof x === "string") x = { req_product: x };
    const p = productOf(x.req_product);
    const det = { ...x };
    if (p) { det.req_product = p.name; det.req_product_type = catName(p); }
    for (const k of PROD_KEYS) if (det[k]) { data[k] = String(det[k]); answered.add(k); autoFilled.add(k); }
    if (!p && det.thickness) carry.thickness = det.thickness;
    if (p && det.thickness && !data.est_variant) { // "18 mm" said before the product was known
      const r = brain.parseVariant(det.thickness, { variants: p.variants || [] });
      if (r.value) { data.est_variant = r.value; answered.add("est_variant"); autoFilled.add("est_variant"); }
    }
    if (data.est_variant && !variantsOf(data).some((v) => v.name === data.est_variant)) { delete data.est_variant; answered.delete("est_variant"); autoFilled.delete("est_variant"); }
    if (!p) { autoFilled.delete("req_product"); if (!x.req_product) delete data.req_product; }
  }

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
    const all = [...products, ...(hasCurrent() ? [currentProduct()] : []), ...queue.map((x) => (typeof x === "string" ? { req_product: x } : x))]
      .map((x) => Object.fromEntries(PROD_KEYS.map((k) => [k, x[k] || ""])));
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
      const u = utterance(text, lang, { rate: 0.92 }); // a little slower: clearer for everyone
      u.onend = done; u.onerror = done;
      window.speechSynthesis.speak(u);
      timer = setTimeout(done, 2500 + u.text.length * 90); // some browsers never fire onend
    } catch { setTimeout(done, 50); }
  }
  // the Tamil question is spoken only if the device has a Tamil voice
  const spoken = (s, extra = "") => (ta() ? s.ta : qOf(s)) + extra;

  // ------------------------------------------------------------ one question
  function show(n, { speak = true, prefix = "" } = {}) {
    stopAll();
    const sameStep = n === i; // re-drawn (language / Speak / repeat), not a new question
    if (!sameStep) { lastHeard = null; phonePartial = ""; partTries = 0; }
    i = n; misses = 0; pending = null;
    const s = STEPS[i];
    const val = data[s.key] ?? "";
    const act = STEPS.filter(applies);
    const pos = Math.max(0, act.indexOf(s));
    const pct = Math.round((pos / act.length) * 100);
    const choices = s.choices ? s.choices(data) : [];
    const filled = CUSTOMER_KEYS.filter((k) => k !== s.key && data[k] && autoFilled.has(k));
    box.innerHTML = `
      <div class="small muted" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span>Question ${pos + 1} of ${act.length}${PROD_KEYS.includes(s.key) || s.key === "more" ? ` · <b>Product ${products.length + 1}</b>${s.section === "Estimate" ? " · Estimate" : ""}`
          : s.section ? ` · <b>${esc(s.section)}</b>` : ""}</span>
        <span class="chips" role="group" aria-label="Voice language">
          <button class="chip sm ${lang === "en-IN" ? "on" : ""}" data-lang="en-IN">English</button>
          <button class="chip sm ${lang === "ta-IN" ? "on" : ""}" data-lang="ta-IN">தமிழ்</button>
          <button class="chip sm ${talk ? "on" : ""}" data-talk title="Read the questions aloud">${icon("chat")} Speak</button>
          <button class="chip sm" data-setup title="Microphone and voice">${icon("settings")} Mic &amp; voice</button>
        </span></div>
      <div style="height:6px;border-radius:6px;background:var(--surface-3);margin:8px 0 16px;overflow:hidden"><div style="height:100%;width:${pct}%;background:var(--primary)"></div></div>
      <h2 style="margin:0 0 4px">${esc(qOf(s))}</h2>
      <div class="ta muted" lang="ta" style="margin-bottom:14px">${esc(s.ta)}</div>
      ${filled.length ? `<div class="vw-got small">${icon("check")}<span>Got from what you said: ${filled.map((k) => `<b>${esc(STEPS[stepOf(k)].label)}</b> ${esc(k === "phone" ? brain.spacedDigits(data[k]) : data[k])}`).join(" · ")}</span></div>` : ""}
      <button class="mic-big" data-mic aria-label="Speak the answer">${icon("mic")}</button>
      <div class="center small muted vw-status" data-status role="status">${speechSupported() ? "" : "Voice works in Chrome or Edge — type the answer below."}</div>
      ${speechSupported() ? `<div class="center tiny muted vw-cmds">Say “go back”, “repeat”, “change the mobile number” or “help” any time</div>` : ""}
      ${lang === "ta-IN" && talk && !pickVoice("ta-IN") ? `<div class="warn-box small" style="margin-top:8px">${icon("info")}<div>This device has no <b>Tamil voice</b>, so questions are read out in English. Your Tamil answers are still understood.
        To hear Tamil: on a computer, open the app in Microsoft Edge, or add Tamil in Windows: Settings → Time &amp; language → Speech → Add voices;
        on Android, Settings → Text-to-speech → install Tamil.</div></div>` : ""}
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
      if (s.multi && ticked.length) return goOnWithTicked();
      handle(input.value, true);
    });
    if (s.multi) { // several models at once: each tap ticks / unticks; Next goes on with all of them
      if (!sameStep) { // back on this question: the current model and the ones waiting come back ticked
        const waiting = queue.filter((x) => typeof x === "string" || (x.req_product && Object.keys(x).length <= 2)).map((x) => (typeof x === "string" ? x : x.req_product));
        ticked = [...new Set([data.req_product, ...waiting].filter(Boolean))];
        queue = queue.filter((x) => !(typeof x === "string" || (x.req_product && Object.keys(x).length <= 2)));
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
        status(tickedNote());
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
    box.querySelector("[data-setup]").addEventListener("click", async () => { // microphone and voice; then the same question again
      stopAll(); setMic(false);
      const { openVoiceSetup } = await import("./voicesetup.js");
      openVoiceSetup({ onClose: () => { if (!closed && !toSummary) show(i, { speak: false }); } });
    });
    if (window.innerWidth > 640 && !speechSupported()) input.focus();
    const which = nextSay;
    nextSay = "";
    if (speak) ask(prefix + which, which ? (ta() ? s.ta : "Tap the picture, or say the name.") : ""); else if (autoMic) listen();
  }

  const shown = (s) => {
    const v = data[s.key];
    if (s.key === "delivery_address" && !v && answered.has(s.key)) return "Same as billing";
    return v ? String(v) : "—";
  };
  const status = (t) => { const el = box.querySelector("[data-status]"); if (el) el.textContent = t; };
  const setError = (t) => { const el = box.querySelector("[data-err]"); if (el) { el.textContent = t || ""; el.hidden = !t; } };
  const setMic = (on) => { const b = box.querySelector("[data-mic]"); if (b) { b.classList.toggle("live", on); if (!on) b.classList.remove("metered"); b.innerHTML = icon(on ? "micOff" : "mic"); } };
  /** The mic button's ring follows the voice (desktop Chrome), so it is plain to see the microphone hears. */
  const level = (v) => { const b = box.querySelector("[data-mic].live"); if (b) { b.classList.add("metered"); b.style.setProperty("--lvl", v.toFixed(3)); } };

  function ask(prefix = "", instead = "") {
    status(talk ? "Asking…" : "");
    say(prefix + (instead || spoken(STEPS[i])),() => { if (autoMic) listen(); else status("Tap the mic and answer, or type."); });
  }

  function listen() {
    if (closed || rec || !speechSupported()) return;
    const s = STEPS[i], step = i;
    const input = box.querySelector("#vw-answer");
    const before = input.value;
    let failed = "";
    const choices = s.choices ? s.choices(data) : [];
    const opt = s.listen || {};
    const hear = s.lang || lang;
    rec = startListening({
      lang: hear, continuous: false,
      // the other language at the same time: an answer in Tamil with English chosen (or the other way) is still understood
      alsoLang: bothLanguages() ? (hear === "ta-IN" ? "en-IN" : "ta-IN") : "",
      onLevel: level, onHint: (msg) => status(msg),
      silenceMs: opt.silenceMs || (s.long ? 2000 : 0), // longer answers: keep listening through short pauses
      doneWhen: opt.doneWhen ? (t) => opt.doneWhen(t, { partial: phonePartial }) : null, keepAlive: !!opt.keepAlive,
      // likely words: the names on screen, the shop's own names / cities, and answers learned for this question
      phrases: [...choices.map((c) => c.label), ...vocabulary(s.key), ...(s.hints ? s.hints() : []),
        ...(PROD_KEYS.includes(s.key) ? productsHint() : [])].slice(0, 300),
      onText: (fin, interim) => { if (step === i) input.value = clean([fin, interim].filter(Boolean).join(" ")) || before; },
      onError: (msg) => { failed = msg; },
      onEnd: (fin, alts) => {
        if (closed || step !== i || !rec) return; // stopped on purpose or moved on
        rec = null; setMic(false);
        if (clean(fin)) { misses = 0; handle(fin, false, alts || []); return; }
        input.value = phonePartial || before;
        if (/denied|not found|internet/i.test(failed)) { autoMic = false; status(failed); toast(failed, "err"); return; }
        if (++misses < 2) { status("I did not hear anything."); say((ta() ? "கேட்கவில்லை. " : "Sorry, I did not hear. ") + spoken(s), listen); }
        else status("Tap the mic and answer, or type the answer and press Next.");
      },
    });
    if (rec) { setMic(true); status(phonePartial ? `${phonePartial} … go on` : "Listening… speak now"); }
  }

  // ------------------------------------------------------------ understand an answer
  /** Of the engine's guesses (best first), the one that fits this question: a guess naming one of the choices on
   * screen, else the first guess the question can understand (e.g. 10 digits for a mobile number).
   * Guesses heard in the other language (extra) are used only when none heard in the chosen language fits: in tests
   * that kept every right answer and understood twice as many answers given in the other language. */
  function bestGuess(s, alts) {
    const list = alts.filter((a) => clean(a.text) && !a.extra), more = alts.filter((a) => clean(a.text) && a.extra);
    const choices = s.choices ? s.choices(data) : [];
    const n = (x) => clean(x).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
    const isChoice = (a) => choices.some((c) => n(c.label) === n(a.text) || n(c.value) === n(a.text));
    const fits = (a) => { const r = s.parse(clean(a.text), data, { partial: phonePartial }); return !r.error && !r.partial; };
    const fromOther = () => more.find(isChoice) || more.find(fits);
    if (list.length < 2) {
      const g = list[0];
      if (!g) return more[0] || null;
      return !more.length || isChoice(g) || brain.detectCommand(g.text) || fits(g) ? g : fromOther() || g;
    }
    const exact = list.find(isChoice);
    if (exact) return exact;
    if (brain.detectCommand(list[0].text)) return list[0];
    return list.find(fits) || fromOther() || list[0];
  }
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
      const yn = brain.parseYesNo(t);
      if (t.split(/\s+/).length <= 3 && yn.value === "Yes") return accept(p.value, p.also);
      if (t.split(/\s+/).length <= 3 && yn.value === "No") { status("Please say it again."); return say(ta() ? "மீண்டும் சொல்லுங்கள்." : "Please say it again.", listen); }
      // anything else is a new answer
    }
    if (!typed && t) {
      const cmd = brain.detectCommand(t);
      if (cmd && !(s.key === "more" && cmd.cmd === "next")) return command(cmd);
    }
    if (s.key === "more") return answerMore(t, typed);
    if (s.multi && !typed && t) { // a model said aloud is ticked like a tap; only Next / "next" goes on to the next question
      if (ticked.length && DONE_TICKING.test(l.replace(/[’]/g, "'").replace(/[.!?,\s]+$/, "").trim())) return goOnWithTicked();
      const onScreen = new Set((s.choices ? s.choices(data) : []).map((c) => c.value));
      let names = brain.understand(t, brainCtx({ step: s.key, categoryName: data.req_product_type })).products
        .map((x) => x.req_product).filter((n) => n && onScreen.has(n));
      if (!names.length) { const r = s.parse(t, data); if (r.error) return retry(r.error, r); names = [r.value]; }
      for (const n of names) if (!ticked.includes(n)) ticked.push(n);
      tickView && tickView();
      setError("");
      status(tickedNote());
      return say(ta() ? "சரி. இன்னும் வேண்டுமா? அல்லது next சொல்லுங்கள்." : "Ticked. Say another one, or say next.", () => { if (autoMic) listen(); });
    }
    if (s.same && !typed && SAME.test(l)) return accept(s.same(data));
    if (KEEP.test(l) && data[s.key] && !typed) return accept(data[s.key]);
    if (!t || (!typed && SKIP.test(l))) {
      if (s.required) { return retry(`${s.label} is needed`); }
      return accept(s.skipValue ?? "");
    }
    // a longer answer can hold other answers too: "Ravi Kumar from Madurai, 98422 12578, needs plywood"
    if (!typed && takeAll(t)) return;
    const r = s.parse(t, data, { typed, partial: phonePartial });
    if (lastHeard && lastHeard.step === i && !typed) lastHeard.result = r.error ? null : r.value;
    if (r.partial && !typed) { // the first part of a mobile number: listen for the rest
      phonePartial = r.partial;
      const input = box.querySelector("#vw-answer"); if (input) input.value = r.partial;
      if (autoMic && speechSupported() && partTries < 3) { partTries++; status(`${r.partial} … go on, say the rest`); return listen(); }
      return retry(r.error);
    }
    if (r.error) return retry(r.error, r);
    phonePartial = "";
    // the engine was unsure, or the town is new to the shop: read it back and wait for "yes"
    const unsureTown = s.key === "city" && r.known === false;
    if (!typed && !s.picker && ((conf > 0 && conf < LOW) || unsureTown)) {
      pending = { value: r.value, also: r.also };
      const input = box.querySelector("#vw-answer"); if (input) input.value = r.value;
      const heard = s.digits === "phone" ? sayDigits(r.value) : r.value;
      status(`I heard “${r.value}”. Say yes, or say it again. You can also correct it and press Next.`);
      return say(ta() ? `${heard}. சரியா? ஆமா என்று சொல்லுங்கள்.` : unsureTown ? `${heard}. I don't know that town yet. Is it right? Say yes, or say it again.`
        : `I heard ${heard}. Is that right? Say yes, or say it again.`, listen);
    }
    if (s.key === "req_product_type" && !r.also?.req_product && r.candidates?.length > 1) { // "plywood": ask which one next
      const names = shortNames(r.candidates).slice(0, 4);
      nextSay = ta() ? "" : `Which one? ${listOr(r.candidates.length > 4 ? [...names, "another one"] : names)}. `;
    }
    accept(r.value, r.also);
  }

  /** Several answers in one sentence → fill them all. Returns true when it took care of the answer. */
  function takeAll(t) {
    const s = STEPS[i];
    if (t.split(/\s+/).length < 3 || !(CUSTOMER_KEYS.includes(s.key) || s.key === "req_product_type" || s.key === "req_product")) return false;
    const u = brain.understand(t, brainCtx({ step: s.key, categoryName: data.req_product_type }));
    const mine = CUSTOMER_KEYS.includes(s.key) ? s.key : "products";
    const others = u.found.filter((k) => k !== mine && !u.guessed.includes(k)); // a guessed name is not taken on another question
    if (!others.length && !(mine === "products" && u.products.length > 1)) return false;
    const got = [];
    for (const k of ["name", "phone", "city", "pincode"]) {
      if (k === s.key || !u[k] || u.guessed.includes(k)) continue;
      if (data[k] && !autoFilled.has(k)) continue; // never replace what the person answered
      data[k] = u[k]; answered.add(k); autoFilled.add(k); got.push(k);
    }
    let first = null;
    if (u.products.length) {
      const list = u.products.map((x) => ({ ...x }));
      if (mine === "products" || !hasCurrent()) first = list.shift();
      queue = [...queue, ...list];
      got.push("products");
    }
    if (mine === "products") {
      if (!first) { // only the customer's details were said: note them and ask this question again
        if (!got.length) return false;
        status(`✓ ${got.map((k) => describe(k)).join(" · ")}`);
        say(heardBack(got) + spoken(s), listen);
        return true;
      }
      if (s.key === "req_product" && !first.req_product) return false; // the model is still not clear: ask it as usual
      applyProduct(first);
      autoFilled.delete(s.key);
      return finishTake(got, s.key);
    }
    if (first) { queue.unshift(first); }
    if (u[s.key]) { // this question's answer was in the sentence too
      data[s.key] = u[s.key]; answered.add(s.key);
      return finishTake(got, s.key);
    }
    // only other answers: say what was understood and ask this question again
    status(`✓ ${got.map((k) => describe(k)).join(" · ")}`);
    say(heardBack(got) + spoken(s), listen);
    return true;
  }
  function finishTake(got, key) {
    const s = STEPS[i];
    lastHeard = null;
    const input = box.querySelector("#vw-answer");
    if (input) input.value = data[key] || "";
    status(`✓ ${[key, ...got].filter((k, n, a) => a.indexOf(k) === n).map((k) => describe(k)).join(" · ")}`);
    setTimeout(() => {
      if (closed) return;
      const prefix = talk ? heardBack([key, ...got.filter((k) => k !== key)]) : "";
      goOn(i, prefix, s);
    }, 450);
    return true;
  }
  const describe = (k) => (k === "products" ? `${queue.length + (hasCurrent() ? 1 : 0)} product${queue.length + (hasCurrent() ? 1 : 0) === 1 ? "" : "s"}`
    : k === "pincode" ? `Pincode ${data.pincode}` : PROD_KEYS.includes(k) ? `${STEPS[stepOf(k)].label}: ${data[k]}`
      : `${STEPS[stepOf(k)].label}: ${k === "phone" ? brain.spacedDigits(data[k]) : data[k]}`);
  /** "Name: Ravi Kumar. Mobile: 9 8 7 6 5, 4 3 2 1 0." — spoken before the next question */
  function heardBack(keys) {
    const parts = [];
    for (const k of keys) {
      if (k === "products") {
        if (hasCurrent()) parts.push([data.req_product || data.req_product_type, data.est_variant, data.req_size, data.req_colour, data.est_qty && qtyText(data.est_qty)].filter(Boolean).join(", "));
        if (queue.length) parts.push(`and ${queue.length} more product${queue.length > 1 ? "s" : ""}`);
      } else if (PROD_KEYS.includes(k)) {
        if (k === "req_product" || k === "req_product_type") parts.push([data.req_product || data.req_product_type, data.est_variant, data.req_size, data.req_colour, data.est_qty && qtyText(data.est_qty)].filter(Boolean).join(", "));
      } else if (data[k]) parts.push(ta() ? (k === "phone" ? sayDigits(data[k]) : data[k]) : `${k === "pincode" ? "Pincode" : STEPS[stepOf(k)].label}: ${k === "phone" || k === "pincode" ? sayDigits(data[k]) : data[k]}`);
    }
    const uniq = [...new Set(parts.filter(Boolean))];
    return uniq.length ? (ta() ? "சரி. " : "Got it. ") + uniq.join(". ") + ". " : "";
  }

  /** "Which models?": go on with every ticked model — the first now, the others after it. */
  function goOnWithTicked() {
    stopAll(); setMic(false);
    if (ticked.length > 1) lastHeard = null;
    queue = [...ticked.slice(1).map((name) => ({ req_product: name })), ...queue];
    const first = ticked[0];
    ticked = [];
    return handle(first, true);
  }
  const tickedNote = () => (ticked.length ? `✓ ${ticked.length} chosen — tap more, or tap Next` : "Tap every model the customer wants, then Next.");

  // ------------------------------------------------------------ spoken commands
  function command(c) {
    const s = STEPS[i];
    stopAll(); setMic(false);
    if (c.cmd === "back") return show(prevIdx(i));
    if (c.cmd === "repeat") return show(i);
    if (c.cmd === "help") { status(HELP); return say(ta() ? HELP_TA : HELP, listen); }
    if (c.cmd === "stop") { autoMic = false; return status("Stopped listening. Tap the mic to speak again."); }
    if (c.cmd === "restart") {
      Object.keys(data).forEach((k) => delete data[k]);
      data.state = "Tamil Nadu";
      products.length = 0; queue = []; ticked = []; answered.clear(); autoFilled.clear(); toSummary = false;
      return show(0, { prefix: talk ? (ta() ? "சரி, முதலில் இருந்து. " : "Okay, starting again. ") : "" });
    }
    if (c.cmd === "next" && s.multi && ticked.length) return goOnWithTicked(); // "next" / "that's all" with models ticked
    if (c.cmd === "next") return data[s.key] ? accept(data[s.key]) : retry(`${s.label} is needed`);
    if (c.cmd === "change") {
      if (PROD_KEYS.includes(c.field) && !hasCurrent() && products.length) { // a product already finished: bring the last one back
        const last = products.pop();
        for (const k of PROD_KEYS) if (last[k]) { data[k] = last[k]; answered.add(k); }
      }
      const k = stepOf(c.field);
      if (k < 0 || !applies(STEPS[k])) return retry(`${STEPS[k]?.label || "That"} is not asked here`);
      autoFilled.delete(c.field);
      resume = true;
      return show(k, { prefix: talk ? (ta() ? "சரி. " : "Okay. ") : "" });
    }
    return listen();
  }

  /** "Another product?": yes / no — or straight away the next product ("yes, 5 flush doors 7 by 3"). */
  function answerMore(t, typed) {
    const yn = brain.parseYesNo(t);
    if (!typed && yn.value !== "No") {
      const u = brain.understand(t, brainCtx());
      if (u.products.length) { queue = [...u.products.map((x) => ({ ...x })), ...queue]; return accept("Yes"); }
    }
    if (yn.error) return retry(yn.error);
    accept(yn.value);
  }

  function retry(msg, r = {}) {
    setError(msg);
    status(msg);
    if (autoMic && speechSupported()) say(r.ask ? msg : msg + ". " + spoken(STEPS[i]), listen);
  }

  function accept(value, also) {
    const s = STEPS[i];
    stopAll(); setMic(false);
    const notAnswer = (h) => SKIP.test(h) || KEEP.test(h) || !!brain.detectCommand(h) || /^(yes|no)$/i.test(h); // "no", "skip", "back"… are not answers
    if (lastHeard && lastHeard.step === i && LEARNABLE.has(s.key) && value && !notAnswer(lastHeard.heard)) {
      const corrected = normText(value) !== normText(lastHeard.result || "");
      if (corrected || lastHeard.recalled) learn(s.key, lastHeard.heard, value, lang); // new correction, or a used one counts up
      heardLog[s.key] = { heard: lastHeard.heard, result: value };
    } else if (LEARNABLE.has(s.key) && value && heardLog[s.key] && normText(heardLog[s.key].result) !== normText(value)) {
      learn(s.key, heardLog[s.key].heard, value, lang); // corrected later by typing / tapping (after Back, or from the summary)
      delete heardLog[s.key];
    }
    lastHeard = null;
    phonePartial = "";
    const changed = data[s.key] !== (value ?? "");
    data[s.key] = value ?? "";
    answered.add(s.key);
    autoFilled.delete(s.key);
    const forget = (...keys) => keys.forEach((k) => { delete data[k]; answered.delete(k); autoFilled.delete(k); });
    if (changed && s.key === "req_product_type" && productOf(data.req_product) && categoryOf(data.req_product_type)?.id !== productOf(data.req_product).category_id) {
      forget("req_product", "req_size", "est_variant");
    }
    if (changed && s.key === "req_product") forget("req_size", "est_variant");
    // the other answers said with this one (a product with its size, a town at the end of the address …)
    const got = [];
    for (const [k, v] of Object.entries(also || {})) {
      if (!v || k === s.key) continue;
      if (k === "thickness") continue;
      if (data[k] && !autoFilled.has(k) && !PROD_KEYS.includes(k)) continue; // never replace what the person answered
      data[k] = String(v); answered.add(k); autoFilled.add(k); got.push(k);
    }
    if (also?.thickness) carry.thickness = also.thickness;
    if (carry.thickness && productOf(data.req_product) && !data.est_variant) { applyProduct({ req_product: data.req_product, thickness: carry.thickness }); carry = {}; }
    if (data.est_variant && productOf(data.req_product) && !variantsOf(data).some((v) => v.name === data.est_variant)) forget("est_variant");
    const input = box.querySelector("#vw-answer");
    if (input) input.value = data[s.key];
    status(`✓ ${s.label}: ${shown(s)}${got.length ? " · " + got.filter((k) => k !== "req_product_type").map((k) => describe(k)).join(" · ") : ""}`);
    const go = () => {
      if (closed) return;
      if (s.key === "more") {
        const more = data.more === "Yes";
        delete data.more; answered.delete("more");
        if (!more) return finish();
        products.push(currentProduct());
        clearProduct();
        const lead = talk ? (ta() ? "சரி, அடுத்த பொருள். " : "Okay, the next product. ") : "";
        if (queue.length) { applyProduct(queue.shift()); return goOn(stepOf("req_product_type") - 1, lead + heardBack(["products"])); }
        return show(stepOf("req_product_type"), { prefix: lead });
      }
      if (toSummary) return summary();
      const lead = readBack(s) + (got.length ? heardBack(got.filter((k) => !PROD_KEYS.includes(k) || k === "req_product")) : "");
      if (resume) { // changed on request: carry on where the questions were left
        resume = false;
        const open = STEPS.findIndex((x) => applies(x) && x.key !== "more" && !data[x.key]);
        if (open >= 0) return show(open, { prefix: lead });
        if (hasCurrent()) return show(stepOf("more"), { prefix: lead });
        return finish();
      }
      goOn(i, lead, s);
    };
    setTimeout(go, 450);
  }

  /** On to the next question still to answer (the next queued product when this one is done). */
  function goOn(from, prefix = "", s = STEPS[from]) {
    const n = nextIdx(from);
    if (queue.length && (n < 0 || STEPS[n]?.key === "more") && hasCurrent()) { // the next ticked / said product
      const back = s && PROD_KEYS.includes(s.key) ? readBack(s) : "";
      products.push(currentProduct());
      clearProduct();
      applyProduct(queue.shift());
      const k = nextIdx(stepOf("req_product_type") - 1);
      const lead = talk ? `${back && !prefix ? back : prefix}${ta() ? "அடுத்து" : "Next"}: ${data.req_product || data.req_product_type}. ` : "";
      if (k < 0 || STEPS[k].key === "more") return goOn(k < 0 ? STEPS.length - 1 : k - 1, lead);
      return show(k, { prefix: lead });
    }
    if (n >= 0 && STEPS[n].key === "req_product_type" && !hasCurrent() && queue.length) { // products said earlier in a sentence
      applyProduct(queue.shift());
      return goOn(n - 1, prefix + heardBack(["products"]));
    }
    if (n < 0) return finish();
    show(n, { prefix });
  }

  /** "Mobile: 9 8 7 6 5, 4 3 2 1 0. " — spoken before the next question so a mistake is noticed at once. */
  function readBack(s) {
    const v = data[s.key];
    if (!talk || !v) return "";
    const said = s.digits === "phone" ? sayDigits(v) : s.key === "est_qty" ? qtyText(v) : v;
    return ta() ? `சரி, ${said}. ` : `${s.label}: ${said}. `;
  }

  // ------------------------------------------------------------ confirm and save
  function finish() {
    if (hasCurrent()) { // the product being asked about joins the list once all its questions are answered
      const missing = STEPS.find((s) => PROD_KEYS.includes(s.key) && applies(s) && s.required && !data[s.key]);
      if (missing) return show(STEPS.indexOf(missing));
      products.push(currentProduct());
      clearProduct();
    }
    if (queue.length) { applyProduct(queue.shift()); return goOn(stepOf("req_product_type") - 1, heardBack(["products"])); }
    const missing = STEPS.find((s) => !PROD_KEYS.includes(s.key) && s.key !== "more" && applies(s) && s.required && !data[s.key]);
    if (missing) return show(STEPS.indexOf(missing));
    if (!products.length) return show(stepOf("req_product_type"));
    if (!estimateMode) return summary();
    stopAll();
    say(ta() ? "மதிப்பீடு தயார்." : "Here is the estimate. Please check it and tap Save customer and estimate.");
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
      <div class="center small muted" data-status role="status" style="margin-top:8px"></div>
      <div style="display:flex;gap:16px;justify-content:center;margin-top:18px">
        <button class="btn btn-lg btn-danger" data-no style="min-width:140px" aria-label="Cancel, do not add">${icon("x")} Cancel</button>
        <button class="btn btn-lg btn-primary" data-yes style="min-width:180px" aria-label="Yes, add this customer">${icon("check")} Add customer</button>
      </div>`;
    box.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => show(Number(b.dataset.edit))));
    box.querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", () => { products.splice(Number(b.dataset.rm), 1); summary(); }));
    box.querySelector("[data-add-product]").addEventListener("click", () => { toSummary = false; show(stepOf("req_product_type")); });
    box.querySelector("[data-no]").addEventListener("click", () => { m.close(); toast("Customer not added", ""); });
    box.querySelector("[data-yes]").addEventListener("click", save);
    say(ta() ? "விவரங்களைச் சரிபார்க்கவும். இந்த வாடிக்கையாளரைச் சேர்க்கலாமா?" : "Please check the details. Is it OK to add this customer? Say yes, or say what to change.",
      () => { if (autoMic) listenSummary(); });
  }
  /** On the summary: "yes" adds the customer, "change the city" goes back to that question. */
  function listenSummary() {
    if (closed || rec || !speechSupported() || !toSummary) return;
    rec = startListening({
      lang, continuous: false, onText: () => {}, onError: () => {},
      onEnd: (fin) => {
        if (closed || !rec || !toSummary) return;
        rec = null;
        const t = clean(fin);
        if (!t) return status("Tap Add customer, or the pencil to change something.");
        const c = brain.detectCommand(t);
        if (c?.cmd === "change") { const k = stepOf(c.field); if (k >= 0 && applies(STEPS[k])) { toSummary = false; return show(k); } }
        if (brain.parseYesNo(t).value === "Yes" && t.split(/\s+/).length <= 4) return save();
        status("Say yes to add the customer, or say what to change — for example “change the city”.");
      },
    });
    if (rec) status("Listening… say yes, or what to change");
  }

  async function save() {
    if (saving) return;
    saving = true;
    stopAll();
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
      if (k >= 0) { toSummary = false; show(k, { prefix: e.message + ". " }); setError(e.message); }
      else { setError(e.message || "Could not save"); toast(e.message || "Could not save", "err"); if (yes) { yes.disabled = false; yes.innerHTML = `${icon("check")} Add customer`; } }
    }
  }

  // start: first unanswered question (all of them when nothing was given)
  const first = STEPS.findIndex((s) => applies(s) && !answered.has(s.key));
  show(first < 0 ? stepOf("req_product_type") : first);
  return m;
}
