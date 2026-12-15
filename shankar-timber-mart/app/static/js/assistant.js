// AI assistant: microphone (Web Speech API) + typed/handwritten text -> structured estimate data.
// The parsed result is ALWAYS shown for confirmation; nothing is saved automatically.
import { api } from "./api.js";
import { icon } from "./icons.js";
import { busy, describeItem, errToast, esc, inr, isAdmin, modal, num, store, toast } from "./ui.js";
import { bothLanguages, openMic, ownMic, releaseMic, watchLevel } from "./mic.js";

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const speechSupported = () => !!SR;

// Browsers that cannot take a list of expected words say so with "phrases-not-supported"; then we stop sending it.
let phrasesOff = false;

/** The parts the engine finished, joined. Some phones repeat the whole sentence in each new part
 *  ("ravi" … "ravi kumar"): a part that begins with what came before replaces it instead of adding to it. */
function joinFinals(list) {
  let acc = "";
  for (const s of list) {
    if (!s) continue;
    const a = acc.toLowerCase(), b = s.toLowerCase();
    if (a && b.startsWith(a)) acc = s;
    else if (a.endsWith(b)) continue;
    else acc = acc ? `${acc} ${s}` : s;
  }
  return acc;
}

/** The guesses of the finished parts: one part → its guesses (best first); several parts → the best of each, joined. */
function guessesOf(finals, extra = {}) {
  if (finals.length === 1) {
    return Array.from(finals[0]).map((a) => ({ text: String(a.transcript || "").trim(), confidence: Number(a.confidence) || 0, ...extra })).filter((a) => a.text);
  }
  const text = joinFinals(finals.map((r) => String(r[0]?.transcript || "").trim()));
  return text ? [{ text, confidence: Math.min(...finals.map((r) => Number(r[0]?.confidence) || 0)), ...extra }] : [];
}

/** Hears the same microphone in a second language (Tamil beside English, or English beside Tamil). finish(done) stops it
 *  and hands over its guesses, marked { lang, extra: true }, waiting at most 1.2 s for the last words. */
function hearAlso(lang, track) {
  const r = new SR();
  r.lang = lang; r.continuous = true; r.interimResults = false; r.maxAlternatives = 5;
  let finals = [], waiting = null, over = false;
  const collect = () => guessesOf(finals, { lang, extra: true });
  const hand = () => { if (waiting) { const f = waiting; waiting = null; f(collect()); } };
  r.onresult = (e) => { finals = Array.from(e.results).filter((x) => x.isFinal); };
  r.onerror = () => {};
  r.onend = () => { over = true; track.stop(); hand(); };
  try { r.start(track); } catch { track.stop(); return null; }
  return {
    finish(done) {
      if (over) { done(collect()); return; }
      waiting = done;
      try { r.stop(); } catch {}
      setTimeout(() => { try { r.abort(); } catch {} hand(); }, 1200);
    },
    abort() { waiting = null; try { r.abort(); } catch {} },
  };
}

/**
 * Listens once. onEnd(finalText, alternatives) — alternatives: up to 5 guesses [{ text, confidence }] for a one-part
 * answer (best first), so the caller can pick the guess that fits the question.
 * phrases: words the answer is likely to be (product names, colours…) — helps recognition where supported.
 * silenceMs: for long answers (an address) keep listening through short pauses; stop after this much silence.
 * doneWhen(text): stop as soon as the answer is complete (e.g. 10 digits of a mobile number heard).
 * keepAlive: some phones stop listening at the first short pause even when asked to keep listening; with keepAlive
 * (and silenceMs) listening starts again by itself and the parts are joined, until the pause is really over.
 * In desktop Chrome it listens to the microphone picked in "Mic & voice" (mic.js), and:
 * alsoLang: hears the other language at the same time; its guesses come after these, marked { lang, extra: true }
 * (finalText is its best guess when nothing was heard in the chosen language).
 * onLevel(0…1): the microphone's live level, for a meter. onHint(message): no sound is coming from the microphone.
 */
export function startListening({ lang = "en-IN", continuous = true, onText, onEnd, onError, phrases = [], silenceMs = 0, doneWhen = null,
  keepAlive = false, alsoLang = "", onLevel = null, onHint = null }) {
  if (!SR) { onError && onError("Voice input works in Google Chrome or Microsoft Edge. Please type or write instead."); return null; }
  let rec = null, finalText = "", parts = [], silence = null, stopped = false, ownStop = false, again = 0, sawError = false;
  let mic = null, other = null, unwatch = null, ended = false, hinted = false, settle = null;
  const oneAnswer = !continuous && !silenceMs;
  const bump = () => {
    if (!silenceMs) return;
    clearTimeout(silence);
    silence = setTimeout(() => { ownStop = true; try { rec.stop(); } catch {} }, silenceMs);
  };
  /** The end: the other language's guesses join these (after them), the microphone is let go, onEnd once. */
  function finish(text, alts) {
    if (ended) return;
    ended = true;
    clearTimeout(silence); clearTimeout(noSpeech); clearTimeout(settle);
    if (unwatch) { unwatch(); unwatch = null; onLevel && onLevel(0); }
    const done = (extra = []) => {
      if (mic) releaseMic(mic);
      onEnd && onEnd(text || extra[0]?.text || "", [...alts, ...extra]);
    };
    if (other) other.finish(done); else done();
  }
  function begin(usePhrases) {
    rec = new SR();
    // our own microphone + one answer: listen on and stop after the first finished phrase (one-answer mode gives
    // no confidence and fewer guesses with a microphone handed over)
    rec.lang = lang; rec.continuous = continuous || silenceMs > 0 || !!mic; rec.interimResults = true; rec.maxAlternatives = 5;
    if (usePhrases && phrases.length && !phrasesOff && window.SpeechRecognitionPhrase && "phrases" in rec) {
      try { rec.phrases = [...new Set(phrases.filter(Boolean))].slice(0, 100).map((p) => new window.SpeechRecognitionPhrase(String(p), 3)); }
      catch { /* not supported here */ }
    }
    let retried = false;
    const earlier = { text: finalText, parts: parts.slice() }; // kept when listening restarts without the word list
    const track = mic ? mic.getAudioTracks()[0]?.clone() : null; // each recognition gets its own copy of the microphone
    rec.onresult = (e) => {
      // rebuilt from every finished part each time, so a part the browser sends twice is not counted twice
      let interim = "";
      const done = [];
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) done.push(r);
        else if (i >= e.resultIndex) interim += r[0].transcript;
      }
      clearTimeout(noSpeech);
      finalText = joinFinals([earlier.text, ...done.map((r) => String(r[0].transcript || "").trim())]);
      parts = [...earlier.parts, ...done.map((r) => Array.from(r).map((a) => ({ text: String(a.transcript || "").trim(), confidence: Number(a.confidence) || 0 })).filter((a) => a.text))];
      bump();
      onText && onText(finalText, interim);
      if (doneWhen && finalText && !interim.trim()) {
        let complete = false;
        try { complete = doneWhen(finalText); } catch {}
        if (complete) { clearTimeout(silence); ownStop = true; try { rec.stop(); } catch {} }
      }
      if (mic && oneAnswer) {
        if (done.length && !interim.trim()) { ownStop = true; try { rec.stop(); } catch {} } // the one answer is in
        // words, then quiet: end as the browser does when listening for one answer (a guess still open is finished)
        clearTimeout(settle);
        settle = setTimeout(() => { ownStop = true; try { rec.stop(); } catch {} }, 1600);
      }
    };
    rec.onerror = (e) => {
      if (e.error === "phrases-not-supported" && !retried) { // listen again without the word list
        phrasesOff = true; retried = true;
        try { rec.onend = null; rec.abort(); } catch {}
        track?.stop();
        begin(false);
        return;
      }
      sawError = true;
      const msg = { "not-allowed": "Microphone permission was denied. Allow the microphone in the browser settings.",
        "no-speech": NO_SPEECH, "network": "Voice recognition needs internet in this browser.",
        "audio-capture": "No microphone found." }[e.error] || "Voice input stopped (" + e.error + ")";
      onError && onError(msg);
    };
    rec.onend = () => {
      track?.stop();
      clearTimeout(silence);
      if (stopped && !finalText) { finish("", []); return; }
      // the phone ended by itself at a short pause: listen on and join the parts (the silence timer still ends it)
      let complete = false;
      if (doneWhen && finalText) { try { complete = doneWhen(finalText); } catch {} }
      if (keepAlive && silenceMs && !stopped && !ownStop && !sawError && finalText && !complete && again < 4) {
        again++;
        begin(usePhrases && !phrasesOff);
        if (rec) { bump(); return; }
      }
      // one part: its guesses; several parts (a long answer): the best guess of each, joined
      const alts = parts.length === 1 ? parts[0]
        : parts.length ? [{ text: finalText, confidence: Math.min(...parts.map((p) => p[0]?.confidence || 0)) }] : [];
      finish(finalText, alts);
    };
    // the silence timer starts only once the person has started speaking (bump() on each result)
    try { if (track) rec.start(track); else rec.start(); } catch (e) { track?.stop(); onError && onError(e.message); rec = null; }
  }
  // one answer from our own microphone: nothing said in 8 seconds ends it, as the browser does by itself otherwise
  let noSpeech = null;
  const startOwn = () => {
    if (!oneAnswer || !mic) return;
    noSpeech = setTimeout(() => {
      if (finalText || stopped) return;
      sawError = true; ownStop = true;
      onError && onError(NO_SPEECH);
      try { rec?.stop(); } catch {}
    }, 8000);
  };
  const handle = { stop: () => { stopped = true; clearTimeout(silence); clearTimeout(noSpeech); clearTimeout(settle); try { rec?.stop(); } catch {} } };
  if (!ownMic()) {
    begin(true);
    return rec ? handle : null;
  }
  openMic().then((s) => {
    mic = s;
    if (stopped) { finish("", []); return; }
    unwatch = watchLevel(s, (level, silent) => {
      onLevel && onLevel(level);
      if (silent && !hinted) { hinted = true; onHint && onHint(NO_SOUND); }
    });
    if (alsoLang && alsoLang !== lang) { const t = s.getAudioTracks()[0]?.clone(); if (t) other = hearAlso(alsoLang, t); }
    begin(true);
    if (rec) startOwn(); else finish("", []);
  }, () => { // the microphone could not be opened here: listen the browser's own way (it explains any problem)
    if (stopped) { finish("", []); return; }
    begin(true);
    if (!rec) finish("", []);
  });
  return handle;
}
const NO_SPEECH = "Did not hear anything. Tap the mic and speak clearly.";
const NO_SOUND = "No sound is coming from the microphone. Check that it is not muted, or pick another one in Mic & voice.";

// ---------------------------------------------------------------- editor bridge
let editorHandler = null;
let pending = null;
export function registerEditor(fn) { editorHandler = fn; return () => { if (editorHandler === fn) editorHandler = null; }; }
export function takePending() { const p = pending; pending = null; return p; }

// ---------------------------------------------------------------- FAB + panel
export function initAssistant() {
  // The floating microphone button (bottom-right) was removed on request; the assistant still opens from
  // "Speak / Write" on the estimate screen.
  document.querySelector(".fab")?.remove();
}

// how much of a spoken order a parse explains: products found, less what had to be assumed and words not understood
const understood = (r) => (r.items || []).reduce((n, it) => n + 4 - (it.assumed || []).length, 0)
  + Object.keys(r.customer || {}).length + (r.customer_match ? 2 : 0) - 2 * (r.unmatched || []).length;

export function openAssistant(prefill = "") {
  const lang = localStorage.getItem("stm_voice_lang") || "en-IN";
  const m = modal({
    title: `${icon("sparkles")} Assistant <small class="ta" lang="ta" style="display:inline">உதவியாளர்</small>`,
    size: "wide",
    body: `
      <div class="grid g2" style="align-items:start">
        <div class="stack">
          <div class="chips" role="group" aria-label="Voice language">
            <button class="chip sm ${lang === "en-IN" ? "on" : ""}" data-lang="en-IN">English (India)</button>
            <button class="chip sm ${lang === "ta-IN" ? "on" : ""}" data-lang="ta-IN">தமிழ்</button>
            <button class="chip sm" data-setup title="Microphone and voice">${icon("settings")} Mic &amp; voice</button>
          </div>
          <button class="mic-big" data-mic aria-label="Start speaking">${icon("mic")}</button>
          <div class="center small muted" data-mic-status>${speechSupported() ? "Tap the mic and speak your order" : "Voice is not supported in this browser — type or use the pen."}</div>
          <div class="field" data-field="text"><label for="as-text">What does the customer need? <small class="ta" lang="ta">வாடிக்கையாளருக்கு என்ன வேண்டும்?</small></label>
            <textarea class="input" id="as-text" name="text" rows="4" placeholder="Example: customer Ravi 98765 43210, 10 sheets 18 mm waterproof plywood 8 by 4, 5 nos model DX 101, transport 800">${esc(prefill)}</textarea>
            <div class="field-error" hidden></div></div>
          <div class="btn-row">
            <button class="btn btn-primary btn-lg" data-parse>${icon("wand")} Understand</button>
            <button class="btn" data-clear>${icon("x")} Clear</button>
          </div>
          <div class="hint">Say the customer name, phone or customer ID (“customer ID 12”), products or model number (“model number DX 101”), sizes (8 by 4), thickness (18 mm), quantity, and charges like transport or labour. You will check everything before it is added.</div>
        </div>
        <div data-result>${resultPlaceholder()}</div>
      </div>`,
    foot: `<button class="btn" data-close>${icon("x")} Close</button><button class="btn btn-primary" data-apply disabled>${icon("check")} ${editorHandler ? "Add to this estimate" : "Start estimate with this"}</button>`,
    onClose: () => rec && rec.stop(),
  });
  const el = m.el;
  const ta = el.querySelector("textarea");
  const micBtn = el.querySelector("[data-mic]");
  const status = el.querySelector("[data-mic-status]");
  const resultEl = el.querySelector("[data-result]");
  const applyBtn = el.querySelector("[data-apply]");
  let rec = null, result = null, baseText = "";

  el.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => {
    localStorage.setItem("stm_voice_lang", b.dataset.lang);
    el.querySelectorAll("[data-lang]").forEach((x) => x.classList.toggle("on", x === b));
  }));
  el.querySelector("[data-setup]").addEventListener("click", async () => {
    if (rec) rec.stop();
    const { openVoiceSetup } = await import("./voicesetup.js");
    openVoiceSetup();
  });
  micBtn.addEventListener("click", () => {
    if (rec) { rec.stop(); return; }
    baseText = ta.value.trim();
    const l = el.querySelector("[data-lang].on")?.dataset.lang || "en-IN";
    rec = startListening({
      lang: l,
      // product names and model numbers help the engine hear the shop's own words
      phrases: (store.catalog?.products || []).flatMap((p) => [p.name, p.model_no]),
      // the other language at the same time: used when it explains the order better (or nothing is heard in the chosen one)
      alsoLang: bothLanguages() ? (l === "ta-IN" ? "en-IN" : "ta-IN") : "",
      onLevel: (v) => { if (rec) { micBtn.classList.add("metered"); micBtn.style.setProperty("--lvl", v.toFixed(3)); } },
      onHint: (msg) => { status.textContent = msg; },
      onText: (fin, interim) => { ta.value = [baseText, fin, interim].filter(Boolean).join(" "); },
      onEnd: (fin, alts = []) => {
        rec = null; micBtn.classList.remove("live", "metered"); micBtn.innerHTML = icon("mic");
        if (fin && !ta.value.includes(fin)) ta.value = [baseText, fin].filter(Boolean).join(" "); // heard only in the other language
        status.textContent = "Stopped. Check the text, then tap Understand.";
        const other = alts.find((a) => a.extra && a.text.trim() && !ta.value.includes(a.text)); // heard in the other language too
        if (ta.value.trim()) parse(other ? [baseText, other.text].filter(Boolean).join(" ") : "");
      },
      onError: (msg) => { status.textContent = msg; toast(msg, "err"); },
    });
    if (rec) { micBtn.classList.add("live"); micBtn.innerHTML = icon("micOff"); status.textContent = "Listening… tap again to stop"; }
  });
  el.querySelector("[data-clear]").addEventListener("click", () => { ta.value = ""; result = null; resultEl.innerHTML = resultPlaceholder(); applyBtn.disabled = true; ta.focus(); });
  const parseBtn = el.querySelector("[data-parse]");
  parseBtn.addEventListener("click", () => parse());

  // otherText: the same words as heard in the other language; whichever explains more of the order is kept
  async function parse(otherText = "") {
    const text = ta.value.trim();
    if (!text) { toast("Speak, write or type something first", "err"); return; }
    await busy(parseBtn, async () => {
      try {
        if (!store.catalog) store.catalog = await api.get("/api/catalog");
        result = await api.post("/api/assistant/parse", { text });
        if (otherText) {
          const alt = await api.post("/api/assistant/parse", { text: otherText }).catch(() => null);
          if (alt && understood(alt) > understood(result)) { result = alt; ta.value = otherText; }
        }
        renderResult();
      } catch (e) { errToast(e); }
    });
  }

  function renderResult() {
    const r = result;
    const c = r.customer || {};
    const custRows = [["name", "Name"], ["phone", "Phone"], ["whatsapp", "WhatsApp"], ["address", "Address"], ["city", "City"], ["gstin", "GSTIN"], ["email", "Email"]]
      .filter(([k]) => c[k]);
    const catalog = store.catalog?.products || [];
    const P = (id) => catalog.find((x) => x.id === id);
    const cm = r.customer_match, cms = r.customer_matches || [], pms = r.product_matches || [];
    const hasAnything = custRows.length || cm || cms.length || r.items.length || pms.length || r.discount || r.notes;
    const custLine = (x) => `<b>${esc(x.name)}</b> <span class="badge info">${esc(x.code)}</span><div class="small muted">${icon("phone")} ${esc(x.phone)}${x.city ? " · " + esc(x.city) : ""}</div>`;

    // ---- customer
    let custHTML = "";
    if (cm) custHTML = `<div class="parsed-item"><input type="checkbox" checked data-use="customer" aria-label="Use this customer"><div class="grow">
          <b>${icon("user")} Customer found</b><div style="margin-top:6px">${custLine(cm)}</div></div></div>`;
    else if (cms.length) {
      const pre = cms.length === 1 && !r.customer_prefer_new ? String(cms[0].id) : "";
      const heard = c.name || (r.search_words || []).join(" ");
      custHTML = `<div class="parsed-item"><input type="checkbox" checked data-use="customer" aria-label="Use customer"><div class="grow">
          <b>${icon("users")} Customers matching “${esc(heard)}” (${cms.length})</b>
          <div class="small muted">${cms.length > 1 ? "Tap the right customer." : "Is this the customer?"}</div>
          <div class="stack" style="margin-top:8px;gap:6px" role="radiogroup" aria-label="Choose customer">
            ${cms.map((x) => `<label class="check" style="align-items:flex-start"><input type="radio" name="cpick" value="${x.id}" ${pre === String(x.id) ? "checked" : ""}><span>${custLine(x)}</span></label>`).join("")}
          </div>
          ${custRows.length ? `<dl class="kv small" style="margin:8px 0 0">${custRows.map(([k, l]) => `<dt>${l}</dt><dd>${esc(c[k])}</dd>`).join("")}</dl>` : ""}
          </div></div>`;
    } else if (custRows.length) custHTML = `<div class="warn-box">${icon("alert")}<div><b>Not a customer yet</b>
          <div class="small">${custRows.map(([k, l]) => `${l}: ${esc(c[k])}`).join(" · ")}</div>
          <div class="small" style="margin-top:6px">Close this, tap <b>Add new customer</b> on the estimate to add them, then speak the items again.</div></div></div>`;

    // ---- products
    const blocked = (it) => !it.price_set && !isAdmin();
    const itemHTML = (it, use, i, checked) => {
      const alts = it.alternatives || [];
      const p = P(it.product_id);
      const price = priceSummary(p);
      return `<div class="parsed-item"><input type="checkbox" ${checked && !blocked(it) ? "checked" : ""} data-use="${use}" data-i="${i}" aria-label="Use ${esc(it.name)}">
        <div class="grow"><b>${esc(it.name)}</b> ${it.model_no ? `<span class="badge info">Model ${esc(it.model_no)}</span>` : ""}
          ${use === "item" ? `<span class="badge ${it.confidence === "high" ? "success" : it.confidence === "medium" ? "info" : "open"}">${it.matched_by === "model" ? "model no. match" : esc(it.confidence) + " match"}</span>` : ""}
          <div class="small muted">${esc(it.category || "")}${price ? " · " + price : ""}</div>
          ${describeItem(it) ? `<div class="small">${esc(describeItem(it))}</div>` : ""}
          <div class="small">Qty <b>${num(it.qty || 1)}</b> ${esc(it.unit)}${it.rate != null ? ` · Rate/amount ₹${num(it.rate, 2)}` : ""}</div>
          ${it.assumed?.length ? `<div class="hint">Assumed: ${esc(it.assumed.join(", "))} — you can change it next.</div>` : ""}
          ${alts.length ? `<label class="small">Or did you mean: <select class="input" style="min-height:42px;margin-top:4px" data-alt="${i}"><option value="">${esc(it.name)}</option>${alts.map((a) => `<option value="${a.product_id}">${esc(a.name)} (${esc(a.category)})</option>`).join("")}</select></label>` : ""}
          ${it.matched_by === "model" ? productDetailsHTML(p) : p ? `<details class="small" style="margin-top:4px"><summary style="cursor:pointer">Product details</summary>${productDetailsHTML(p)}</details>` : ""}
          ${blocked(it) ? `<div class="field-error">${icon("alert")} Price not set by admin — cannot be added yet.</div>` : ""}</div></div>`;
    };

    const heardWords = (r.search_words || []).concat((r.unmatched || []).filter((u) => !u.startsWith("model "))).filter(Boolean);
    resultEl.innerHTML = !hasAnything ? `<div class="warn-box">${icon("alert")}<div>No customer or product matches ${heardWords.length ? heardWords.map((w) => `“${esc(w)}”`).join(", ") : "that"}.
        <div class="small" style="margin-top:6px">Try a customer name, phone or ID (“customer ID 12”), a product (“10 sheets 18 mm plywood 8 by 4”) or a model number.</div>
        ${r.unmatched?.some((u) => u.startsWith("model ")) ? `<div class="small" style="margin-top:6px">${r.unmatched.filter((u) => u.startsWith("model ")).map(esc).join("<br>")}</div>` : ""}</div></div>` : `
      <div class="stack">
        <h3>${icon("check")} I found:</h3>
        ${r.customer_id_not_found ? `<div class="warn-box">${icon("alert")}<div>Customer ID <b>${esc(r.customer_id_not_found)}</b> was not found. Check the number or say the customer name/phone.</div></div>` : ""}
        ${custHTML}
        ${r.items.map((it, i) => itemHTML(it, "item", i, true)).join("")}
        ${pms.length ? `<div><b>${icon("package")} ${r.items.length ? "More matching products" : "Matching products"} (${pms.length})</b><div class="small muted">Tick the ones the customer wants.</div></div>
          ${pms.map((it, i) => itemHTML(it, "pm", i, false)).join("")}` : ""}
        ${r.discount ? `<div class="parsed-item"><input type="checkbox" checked data-use="discount"><div><b>${icon("percent")} Discount</b><div class="small">${r.discount.type === "percent" ? num(r.discount.value) + "%" : "₹" + num(r.discount.value, 2)}</div></div></div>` : ""}
        ${r.notes ? `<div class="parsed-item"><input type="checkbox" checked data-use="notes"><div><b>${icon("edit")} Notes</b><div class="small">${esc(r.notes)}</div></div></div>` : ""}
        ${r.unmatched?.length ? `<div class="warn-box">${icon("info")}<div>Not found: ${r.unmatched.map((u) => `“${esc(u)}”`).join(", ")}</div></div>` : ""}
      </div>`;
    resultEl.querySelectorAll("[data-alt]").forEach((s) => s.addEventListener("change", () => {
      const i = Number(s.dataset.alt);
      const pid = Number(s.value);
      if (!pid) return;
      const p = P(pid);
      if (p) Object.assign(r.items[i], { product_id: p.id, name: p.name, category: store.catalog?.categories?.find((x) => x.id === p.category_id)?.name, model_no: p.model_no, pricing_basis: p.pricing_basis, unit: p.unit, variant_id: null, variant_name: null, price_set: p.price_set });
    }));
    // choosing a customer from the list ticks the customer box
    resultEl.querySelectorAll('[name="cpick"]').forEach((x) => x.addEventListener("change", () => { const cb = resultEl.querySelector('[data-use="customer"]'); if (cb) cb.checked = true; }));
    applyBtn.disabled = !hasAnything;
  }

  applyBtn.addEventListener("click", () => {
    if (!result) return;
    const pick = (sel) => !!el.querySelector(sel)?.checked;
    let useCust = pick('[data-use="customer"]');
    let customer_id = null;
    if (useCust && result.customer_match) customer_id = result.customer_match.id;
    else if (useCust && result.customer_matches?.length) {
      const v = el.querySelector('[name="cpick"]:checked')?.value;
      if (!v) {
        const c = result.customer || {};
        if (c.name || c.phone) { toast("Tap which customer this is, or untick the customer", "err"); return; }
        useCust = false; // only a search list and nobody picked: go on without a customer
      } else customer_id = Number(v);
    }
    const ticked = (use, list) => (list || []).filter((_, i) => el.querySelector(`[data-use="${use}"][data-i="${i}"]`)?.checked);
    const chosen = {
      customer: useCust && customer_id ? result.customer : null, customer_id,
      items: [...ticked("item", result.items), ...ticked("pm", result.product_matches).map((it) => ({ ...it, qty: it.qty || 1 }))],
      discount: pick('[data-use="discount"]') ? result.discount : null,
      notes: pick('[data-use="notes"]') ? result.notes : "",
    };
    if (!chosen.customer && !chosen.customer_id && !chosen.items.length && !chosen.discount && !chosen.notes) {
      toast("Tick a customer or at least one product first", "err"); return;
    }
    m.close();
    if (editorHandler) editorHandler(chosen);
    else { pending = chosen; location.hash = "#/estimates/new"; }
  });
  if (prefill) parse();
}

const BASIS_LABEL = { unit: "", sqft: "/sq.ft", cft: "/cu.ft", rft: "/r.ft" };
export function priceOf(p, x) {
  const u = BASIS_LABEL[p.pricing_basis] || "";
  if (p.price_mode === "range") return x.min_price != null && x.max_price != null ? `${inr(x.min_price)} – ${inr(x.max_price)}${u}` : "price not set";
  return x.price != null ? inr(x.price) + u : "price not set";
}
export function priceSummary(p) {
  if (!p) return "";
  if (!p.variants?.length) return priceOf(p, p);
  const ps = p.variants.filter((v) => v.price_set).map((v) => (p.price_mode === "range" ? v.effective.min_price : v.effective.price)).filter((x) => x != null);
  return ps.length ? `from ${inr(Math.min(...ps))}${BASIS_LABEL[p.pricing_basis] || ""}` : "price not set";
}
export function productDetailsHTML(p) {
  if (!p) return "";
  const cat = (store.catalog?.categories || []).find((c) => c.id === p.category_id);
  const opts = Object.entries(p.options || {}).filter(([k]) => k !== "sizes");
  const rowsKV = [
    ["Category", [cat?.name, p.subcategory].filter(Boolean).join(" · ")],
    ["Price", p.variants.length ? p.variants.map((v) => `${esc(v.name)}: ${v.price_set ? priceOf(p, v.effective) : "price not set"}`).join("<br>") : priceOf(p, p), true],
    ["GST", `${num(p.gst_rate)}%${p.hsn ? " · HSN " + esc(p.hsn) : ""}`, true],
    ["Sizes", (p.options?.sizes || []).map(([a, b]) => `${a} × ${b} ft`).join(", ")],
    ...opts.map(([k, v]) => [k, v.join(", ")]),
    ["Details", p.description],
    ["Features", p.features],
  ].filter(([, v]) => v);
  return `<dl class="kv small" style="margin:8px 0 0;padding:8px 10px;border-radius:10px;background:var(--surface-2, rgba(127,127,127,.08))">
    ${rowsKV.map(([k, v, html]) => `<dt>${esc(k)}</dt><dd>${html ? v : esc(v)}</dd>`).join("")}</dl>`;
}

function resultPlaceholder() {
  return `<div class="empty" style="padding:24px 10px">${icon("sparkles")}<h3>Results appear here</h3><p class="small">Customer, products, sizes, quantities and charges — ready to check before adding.</p></div>`;
}
