// Voice-guided "New customer": asks one question at a time (spoken aloud + on screen), listens to the answer,
// fills it in and moves on. Ends with a summary: ✓ adds the customer, ✗ cancels. Typing always works too.
import { api, qs } from "./api.js";
import { icon } from "./icons.js";
import { speechSupported, startListening } from "./assistant.js";
import { confirmDialog, esc, modal, store, toast } from "./ui.js";

// ---------------------------------------------------------------- spoken-text helpers (exported for reuse/tests)
const DIGIT_WORDS = {
  zero: 0, oh: 0, o: 0, one: 1, won: 1, two: 2, to: 2, too: 2, three: 3, tree: 3, four: 4, for: 4, five: 5,
  six: 6, seven: 7, eight: 8, ate: 8, nine: 9,
  "பூஜ்ஜியம்": 0, "ஒன்று": 1, "ஒண்ணு": 1, "இரண்டு": 2, "ரெண்டு": 2, "மூன்று": 3, "மூணு": 3, "நான்கு": 4, "நாலு": 4,
  "ஐந்து": 5, "அஞ்சு": 5, "ஆறு": 6, "ஏழு": 7, "எட்டு": 8, "ஒன்பது": 9,
};

/** "nine eight double four 3 2 1 0 9 9" -> "9844321099" */
export function spokenDigits(text) {
  const toks = String(text || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").split(" ").filter(Boolean);
  let out = "", rep = 1;
  for (const t of toks) {
    if (t === "double") { rep = 2; continue; }
    if (t === "triple") { rep = 3; continue; }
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

// ---------------------------------------------------------------- questions
const SKIP = /^(skip|no|none|nothing|nil|not available|n\/?a|no gst|illa|illai|venam|vendam|இல்லை|வேண்டாம்|next)$/i;
const KEEP = /^(next|ok|okay|correct|right|yes|fine|சரி)$/i;
const SAME = /^(same|same as (mobile|phone|billing|above)( number| address)?|same (number|address)|yes|ok|okay|athe|அதே|ஆமா|ஆம்)$/i;
const BACK = /^(back|go back|previous|பின்னால்)$/i;

const STEPS = [
  { key: "name", label: "Name", q: "What is the customer's name?", ta: "வாடிக்கையாளர் பெயர் என்ன?", required: true,
    parse: (t) => { const v = title(strip(t, /^((the\s+)?(customer|client|his|her|my)\s*)?(name)?\s*(is|:)?\s+/i)); return v.length >= 2 ? { value: v } : { error: "The name is too short" }; } },
  { key: "phone", label: "Mobile", q: "What is the mobile number?", ta: "கைபேசி எண் என்ன?", required: true, numeric: true, parse: phoneFrom },
  { key: "whatsapp", label: "WhatsApp", q: "WhatsApp number? Say same if it is the same as mobile, or say skip.", ta: "வாட்ஸ்அப் எண்? அதே என்றால் 'அதே' சொல்லுங்கள்.", numeric: true,
    same: (d) => d.phone, sameLabel: "Same as mobile", parse: phoneFrom },
  { key: "email", label: "Email", q: "Email address? Or say skip.", ta: "மின்னஞ்சல்? இல்லையென்றால் 'இல்லை'.", lang: "en-IN", parse: emailFrom },
  { key: "address", label: "Billing address", q: "What is the billing address? Or say skip.", ta: "முகவரி என்ன?", long: true,
    parse: (t) => ({ value: strip(t, /^(the\s+)?(billing\s+)?address\s*(is|:)?\s+/i) }) },
  { key: "delivery_address", label: "Delivery address", q: "Delivery or site address? Say same if it is the same as billing.", ta: "டெலிவரி முகவரி? அதே என்றால் 'அதே'.", long: true,
    same: () => "", sameLabel: "Same as billing", parse: (t) => ({ value: strip(t, /^(the\s+)?(delivery|site)?\s*address\s*(is|:)?\s+/i) }) },
  { key: "city", label: "City / Town", q: "Which city or town?", ta: "எந்த ஊர்?", parse: (t) => ({ value: title(strip(t, /^(the\s+)?(city|town)\s*(is|:)?\s+/i)) }) },
  { key: "pincode", label: "Pincode", q: "Pincode? Or say skip.", ta: "பின்கோடு?", numeric: true,
    parse: (t) => { const d = spokenDigits(t); return /^\d{6}$/.test(d) ? { value: d } : { error: `Pincode has 6 digits${d ? ` (I heard ${d})` : ""}` }; } },
  { key: "state", label: "State", q: "Which state? Say skip for Tamil Nadu.", ta: "எந்த மாநிலம்? தமிழ்நாடு என்றால் 'இல்லை'.", skipValue: "Tamil Nadu", parse: stateFrom },
  { key: "gstin", label: "GSTIN", q: "GST number, if it is a business? Or say skip.", ta: "ஜிஎஸ்டி எண்? இல்லையென்றால் 'இல்லை'.", lang: "en-IN", upper: true, parse: gstinFrom },
];

// ---------------------------------------------------------------- speech output
let voices = [];
const loadVoices = () => { try { voices = window.speechSynthesis?.getVoices() || []; } catch { voices = []; } };
if (window.speechSynthesis) { loadVoices(); window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices); }
const pickVoice = (lang) => voices.find((v) => v.lang?.replace("_", "-") === lang) || voices.find((v) => v.lang?.toLowerCase().startsWith(lang.slice(0, 2)));

// ---------------------------------------------------------------- the wizard
/**
 * openVoiceCustomer({ initial, onSaved(customer), onClose() })
 * onSaved is called with the saved (or chosen existing) customer.
 */
export function openVoiceCustomer({ initial = {}, onSaved, onClose } = {}) {
  const data = { state: "Tamil Nadu" };
  STEPS.forEach((s) => { if (initial[s.key]) data[s.key] = String(initial[s.key]); });
  let lang = localStorage.getItem("stm_voice_lang") || "en-IN";
  let talk = localStorage.getItem("stm_voice_talk") !== "0";
  let i = 0, rec = null, closed = false, misses = 0, toSummary = false, handedOff = false, autoMic = speechSupported(), saving = false;
  let resume = null; // question to come back to after correcting an earlier answer
  // prefilled values count as answered only when they are valid (e.g. 6 typed digits are not a mobile number)
  const answered = new Set(STEPS.filter((s) => s.key !== "state" && initial[s.key] && !s.parse(String(initial[s.key]), data).error).map((s) => s.key));

  const m = modal({
    title: `${icon("mic")} New customer by voice <small class="ta" lang="ta" style="display:inline">குரல் மூலம்</small>`,
    size: "wide",
    body: `<div data-wiz></div>`,
    foot: `<button class="btn" data-form>${icon("edit")} Use the form instead</button><button class="btn" data-close>${icon("x")} Cancel</button>`,
    onClose: () => { closed = true; stopAll(); if (!handedOff) onClose && onClose(); },
  });
  const box = m.el.querySelector("[data-wiz]");
  m.el.querySelector("[data-form]").addEventListener("click", async () => {
    handedOff = true; m.close();
    const { openCustomerModal } = await import("./pages/customers.js");
    openCustomerModal({ initial: { ...data }, onSaved, onClose });
  });

  function stopAll() {
    if (rec) { const r = rec; rec = null; r.stop(); }
    try { window.speechSynthesis?.cancel(); } catch {}
  }

  function say(text, then) {
    const done = (() => { let fired = false; return () => { if (fired || closed) return; fired = true; clearTimeout(timer); then && then(); }; })();
    let timer = null;
    if (!talk || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") { setTimeout(done, 50); return; }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang; const v = pickVoice(lang); if (v) u.voice = v;
      u.rate = 1; u.onend = done; u.onerror = done;
      window.speechSynthesis.speak(u);
      timer = setTimeout(done, 2500 + text.length * 90); // some browsers never fire onend
    } catch { setTimeout(done, 50); }
  }
  // the Tamil question is spoken only if the device has a Tamil voice
  const spoken = (s, extra = "") => (lang === "ta-IN" && pickVoice("ta-IN") ? s.ta : s.q) + extra;

  // ------------------------------------------------------------ one question
  function show(n, { speak = true, prefix = "" } = {}) {
    stopAll();
    i = n; misses = 0;
    const s = STEPS[i];
    const val = data[s.key] ?? "";
    const pct = Math.round((i / STEPS.length) * 100);
    box.innerHTML = `
      <div class="small muted" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span>Question ${i + 1} of ${STEPS.length}${s.required ? " · required" : " · optional"}</span>
        <span class="chips" role="group" aria-label="Voice language">
          <button class="chip sm ${lang === "en-IN" ? "on" : ""}" data-lang="en-IN">English</button>
          <button class="chip sm ${lang === "ta-IN" ? "on" : ""}" data-lang="ta-IN">தமிழ்</button>
          <button class="chip sm ${talk ? "on" : ""}" data-talk title="Read the questions aloud">${icon("chat")} Speak</button>
        </span></div>
      <div style="height:6px;border-radius:6px;background:var(--surface-3);margin:8px 0 16px;overflow:hidden"><div style="height:100%;width:${pct}%;background:var(--primary)"></div></div>
      <h2 style="margin:0 0 4px">${esc(s.q)}</h2>
      <div class="ta muted" lang="ta" style="margin-bottom:14px">${esc(s.ta)}</div>
      <button class="mic-big" data-mic aria-label="Speak the answer">${icon("mic")}</button>
      <div class="center small muted" data-status role="status">${speechSupported() ? "" : "Voice works in Chrome or Edge — type the answer below."}</div>
      <div class="field" data-field="answer" style="margin-top:10px">
        <label for="vw-answer">Answer <small class="muted">(you can also type or correct it)</small></label>
        ${s.long ? `<textarea class="input" id="vw-answer" rows="2">${esc(val)}</textarea>`
          : `<input class="input" id="vw-answer" value="${esc(val)}" ${s.numeric ? 'inputmode="numeric"' : ""} ${s.upper ? 'style="text-transform:uppercase"' : ""} autocomplete="off">`}
        <div class="field-error" data-err hidden></div>
      </div>
      <div class="btn-row" style="margin-top:12px">
        <button class="btn" data-back ${i === 0 ? "disabled" : ""}>${icon("left")} Back</button>
        ${s.same ? `<button class="btn" data-same>${icon("check")} ${esc(s.sameLabel)}</button>` : ""}
        ${!s.required ? `<button class="btn" data-skip>Skip</button>` : ""}
        <button class="btn btn-primary btn-lg" data-next style="margin-left:auto">${toSummary ? "Done" : "Next"} ${icon("right")}</button>
      </div>
      ${answered.size ? `<div class="chips" style="margin-top:16px">${STEPS.map((x, k) => answered.has(x.key) && k !== i ? `<button class="chip sm" data-jump="${k}" title="Change">${esc(x.label)}: ${esc(shown(x))}</button>` : "").join("")}</div>` : ""}`;
    const input = box.querySelector("#vw-answer");
    box.querySelector("[data-mic]").addEventListener("click", () => { if (rec) { stopAll(); setMic(false); } else { autoMic = true; misses = 0; listen(); } });
    box.querySelector("[data-back]").addEventListener("click", () => show(Math.max(0, i - 1)));
    box.querySelector("[data-skip]")?.addEventListener("click", () => accept(s.skipValue ?? ""));
    box.querySelector("[data-same]")?.addEventListener("click", () => accept(s.same(data)));
    box.querySelector("[data-next]").addEventListener("click", () => handle(input.value, true));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handle(input.value, true); } });
    input.addEventListener("input", () => { if (rec) { stopAll(); setMic(false); status("Typing — press Next when done."); } });
    box.querySelectorAll("[data-jump]").forEach((b) => b.addEventListener("click", () => { if (!toSummary && resume == null) resume = i; show(Number(b.dataset.jump)); }));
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
    rec = startListening({
      lang: s.lang || lang, continuous: false,
      onText: (fin, interim) => { if (step === i) input.value = clean([fin, interim].filter(Boolean).join(" ")) || before; },
      onError: (msg) => { failed = msg; },
      onEnd: (fin) => {
        if (closed || step !== i || !rec) return; // stopped on purpose or moved on
        rec = null; setMic(false);
        if (clean(fin)) { misses = 0; handle(fin); return; }
        input.value = before;
        if (/denied|not found|internet/i.test(failed)) { autoMic = false; status(failed); toast(failed, "err"); return; }
        if (++misses < 2) { status("I did not hear anything."); say("Sorry, I did not hear. " + spoken(s), listen); }
        else status("Tap the mic and answer, or type the answer and press Next.");
      },
    });
    if (rec) { setMic(true); status("Listening… speak now"); }
  }

  // ------------------------------------------------------------ understand an answer
  function handle(raw, typed = false) {
    const s = STEPS[i];
    const t = clean(raw);
    const l = t.toLowerCase();
    setError("");
    if (!typed && BACK.test(l)) return show(Math.max(0, i - 1));
    if (s.same && !typed && SAME.test(l)) return accept(s.same(data));
    if (KEEP.test(l) && data[s.key] && !typed) return accept(data[s.key]);
    if (!t || (!typed && SKIP.test(l))) {
      if (s.required) { return retry(`${s.label} is needed`); }
      return accept(s.skipValue ?? "");
    }
    const r = s.parse(t, data);
    if (r.error) return retry(r.error);
    accept(r.value);
  }

  function retry(msg) {
    setError(msg);
    status(msg);
    if (autoMic && speechSupported()) say(msg + ". " + spoken(STEPS[i]), listen);
  }

  function accept(value) {
    const s = STEPS[i];
    stopAll(); setMic(false);
    data[s.key] = value ?? "";
    answered.add(s.key);
    const input = box.querySelector("#vw-answer");
    if (input) input.value = data[s.key];
    status(`✓ ${s.label}: ${shown(s)}`);
    const go = () => {
      if (closed) return;
      if (resume != null && resume !== i) { const r = resume; resume = null; show(r); return; }
      resume = null;
      if (toSummary || i + 1 >= STEPS.length) summary(); else show(i + 1);
    };
    setTimeout(go, 450);
  }

  // ------------------------------------------------------------ confirm and save
  function summary() {
    stopAll();
    toSummary = true;
    box.innerHTML = `
      <h2 style="margin:0 0 4px">Is it OK to add this customer?</h2>
      <div class="ta muted" lang="ta" style="margin-bottom:12px">இந்த வாடிக்கையாளரைச் சேர்க்கலாமா?</div>
      <div class="card" style="padding:12px 14px"><dl class="kv" style="margin:0">
        ${STEPS.map((s, k) => `<dt>${esc(s.label)}</dt><dd style="display:flex;gap:8px;align-items:center;justify-content:space-between">
          <span data-v="${s.key}">${esc(shown(s))}</span>
          <button class="btn btn-ghost btn-icon btn-sm" data-edit="${k}" aria-label="Change ${esc(s.label)}" title="Change">${icon("edit")}</button></dd>`).join("")}
      </dl></div>
      <div class="field-error" data-err hidden style="margin-top:8px"></div>
      <div style="display:flex;gap:16px;justify-content:center;margin-top:18px">
        <button class="btn btn-lg btn-danger" data-no style="min-width:140px" aria-label="Cancel, do not add">${icon("x")} Cancel</button>
        <button class="btn btn-lg btn-primary" data-yes style="min-width:180px" aria-label="Yes, add this customer">${icon("check")} Add customer</button>
      </div>`;
    box.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => show(Number(b.dataset.edit))));
    box.querySelector("[data-no]").addEventListener("click", () => { m.close(); toast("Customer not added", ""); });
    box.querySelector("[data-yes]").addEventListener("click", save);
    const missing = STEPS.find((s) => s.required && !data[s.key]);
    if (missing) { show(STEPS.indexOf(missing)); return; }
    say(lang === "ta-IN" && pickVoice("ta-IN") ? "விவரங்களைச் சரிபார்க்கவும். இந்த வாடிக்கையாளரைச் சேர்க்கலாமா?" : "Please check the details. Is it OK to add this customer?");
  }

  async function save() {
    if (saving) return;
    saving = true;
    const yes = box.querySelector("[data-yes]");
    if (yes) { yes.disabled = true; yes.innerHTML = `${icon("check")} Saving…`; }
    const body = Object.fromEntries(STEPS.map((s) => [s.key, data[s.key] || ""]));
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
  const first = STEPS.findIndex((s) => !answered.has(s.key));
  if (first < 0) summary(); else show(first);
  return m;
}
