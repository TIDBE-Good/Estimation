// The shop's AI assistant (works offline — the thinking happens in the app's own server, no outside AI service).
// Opened from the ✨ button in the top bar and from the Home "AI highlights". Speak or type in English or Tamil;
// it answers aloud with figures, lists, steps and buttons, opens pages, gives the day's briefing and learns from taps.
// Read-only: it never saves, changes or deletes anything.
import { api } from "./api.js";
import { icon } from "./icons.js";
import { barChart, bindChartTips, esc, fdate, inr, inr0, modal, store, toast, whatsappLink, whatsappPdf } from "./ui.js";
import { speechSupported, startListening } from "./assistant.js";
import { loadMemory, vocabulary } from "./voicelearn.js";
import { bothLanguages } from "./mic.js";
import { pickVoice, utterance } from "./voiceout.js";

export const AI_ICON = `<svg class="ai-ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="3" width="7" height="11" rx="3.5"></rect><path d="M3.5 11a6 6 0 0 0 12 0"></path><path d="M9.5 17v4"></path><path d="M19 1.8l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z" fill="currentColor" stroke-width="1"></path></svg>`;
const SPEAKER = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"></path><path d="M15.5 8.5a5 5 0 0 1 0 7"></path><path d="M19 5a10 10 0 0 1 0 14"></path></svg>`;
const TEACHABLE = new Set(["today", "sales", "collections", "dues", "top_products", "top_customers", "estimates", "customer_info",
  "contact", "customers_count", "price", "unpriced", "gst", "staff", "analysis"]);
const ls = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const todayKey = () => new Date().toISOString().slice(0, 10);

// one conversation per person, kept while the app is open (closing the panel does not lose it)
const S = { user: null, log: [], ctx: {}, m: null, rec: null, busy: false, navigating: false, voiceTurn: false, misses: 0, lastMiss: null,
  lang: ls.get("stm_ai_lang", ls.get("stm_voice_lang", "en-IN")) === "ta-IN" ? "ta-IN" : "en-IN", talk: ls.get("stm_ai_talk", "1") !== "0" };

// ---------------------------------------------------------------- speech out
// (the voice — Indian English / Tamil first — and how numbers are read: voiceout.js)
let speakGen = 0;
function stopSpeaking() { speakGen++; try { window.speechSynthesis?.cancel(); } catch {} }
/** Reads a reply aloud in the chosen language (English fallback when the phone has no Tamil voice). */
function speak(reply, onDone) {
  const synth = window.speechSynthesis;
  if (!synth || !S.talk) { onDone && onDone(); return; }
  stopSpeaking();
  const gen = speakGen;
  let lang = reply.lang === "ta" ? "ta-IN" : "en-IN";
  let text = reply.speak || reply.say || "";
  if (lang === "ta-IN" && !pickVoice("ta-IN") && reply.speak_en) {
    lang = "en-IN"; text = reply.speak_en;
    if (!S.warnedTa) { S.warnedTa = true; status("This phone has no Tamil voice, so answers are read in English. (Android: Settings → Text-to-speech → add Tamil.)"); }
  }
  // English: "₹45,250" is read "rupees forty five thousand two hundred and fifty" (voiceout.js)
  if (lang === "ta-IN") text = text.replace(/₹\s?/g, "ரூபாய் ");
  text = text.replace(/[—–]/g, ", ").replace(/[“”"✨]/g, "").replace(/\s+/g, " ").trim();
  // long answers are read in sentence-sized parts (some phones stop reading after ~15 seconds); a decimal point or
  // the comma in "1,04,939" does not end a part
  const parts = text.match(/(?:[^.!?।]|\.(?=\d))+[.!?।]?/g) || [text];
  let i = 0;
  const next = () => {
    if (gen !== speakGen) return;
    if (i >= parts.length) { onDone && onDone(); return; }
    const u = utterance(parts[i++].trim(), lang, { rate: lang === "ta-IN" ? 0.95 : 1 });
    u.onend = next; u.onerror = () => { if (gen === speakGen) { onDone && onDone(); speakGen++; } };
    synth.speak(u);
  };
  next();
}

// ---------------------------------------------------------------- panel
function status(msg) { const el = S.m?.el.querySelector("[data-status]"); if (el) el.textContent = msg || ""; }
function resetIfNewUser() {
  const id = store.user?.id || null;
  if (S.user !== id) { S.user = id; S.log = []; S.ctx = {}; S.lastMiss = null; }
}

/** Opens the assistant. ask: a question to ask straight away (Home highlights, suggestions). */
export function openAgent({ ask: question = "" } = {}) {
  resetIfNewUser();
  if (S.m) { if (question) ask(question); return; }
  loadMemory();
  S.navigating = false;
  const m = modal({
    title: "AI Assistant", size: "ai-panel",
    body: `<div class="ai-tools">
        <div class="chips" data-lang role="group" aria-label="Language">
          <button class="chip sm" data-l="en-IN">English</button><button class="chip sm" data-l="ta-IN">தமிழ்</button></div>
        <button class="chip sm" data-talk aria-pressed="${S.talk}">${SPEAKER}<span></span></button>
        <button class="chip sm" data-setup title="Microphone and voice">${icon("settings")} Mic &amp; voice</button>
      </div>
      <div class="ai-log" data-log aria-live="polite"></div>`,
    foot: `<div class="ai-sugg" data-sugg></div>
      <form class="ai-ask" data-askform autocomplete="off">
        <button type="button" class="ai-mic" data-mic aria-label="Speak">${icon("mic")}</button>
        <input class="input" name="q" maxlength="300" placeholder="Ask anything… / எதையும் கேளுங்கள்…" aria-label="Your question" data-nohelper>
        <button class="btn btn-primary btn-icon" type="submit" aria-label="Ask">${icon("right")}</button>
      </form>
      <div class="ai-status small muted" data-status role="status"></div>`,
    onClose: () => {
      stopListening();
      if (!S.navigating) stopSpeaking();
      S.m = null;
      document.querySelectorAll("[data-ai]").forEach((b) => b.classList.remove("on"));
    },
  });
  S.m = m;
  document.querySelectorAll("[data-ai]").forEach((b) => b.classList.add("on"));
  m.el.querySelector(".modal-head h2").innerHTML = `<span class="ai-title"><span class="ai-badge">${AI_ICON}</span><span>AI Assistant<small>Works offline · ask by voice or typing</small></span></span>`;
  const el = m.el;
  const paintTools = () => {
    el.querySelectorAll("[data-l]").forEach((b) => b.classList.toggle("on", b.dataset.l === S.lang));
    const t = el.querySelector("[data-talk]");
    t.classList.toggle("on", S.talk); t.setAttribute("aria-pressed", String(S.talk));
    t.querySelector("span").textContent = S.talk ? "Voice on" : "Voice off";
  };
  paintTools();
  el.querySelectorAll("[data-l]").forEach((b) => b.addEventListener("click", () => { S.lang = b.dataset.l; ls.set("stm_ai_lang", S.lang); paintTools(); }));
  el.querySelector("[data-talk]").addEventListener("click", () => { S.talk = !S.talk; ls.set("stm_ai_talk", S.talk ? "1" : "0"); if (!S.talk) stopSpeaking(); paintTools(); });
  el.querySelector("[data-setup]").addEventListener("click", async () => {
    stopListening(); stopSpeaking();
    const { openVoiceSetup } = await import("./voicesetup.js");
    openVoiceSetup();
  });
  el.querySelector("[data-askform]").addEventListener("submit", (e) => {
    e.preventDefault();
    const inp = el.querySelector("[name=q]");
    const t = inp.value.trim();
    if (!t) { inp.focus(); return; }
    inp.value = "";
    ask(t, { voice: false });
  });
  el.querySelector("[data-mic]").addEventListener("click", () => (S.rec ? stopListening() : listen()));
  el.addEventListener("click", onLogClick);
  // earlier conversation, then the day's briefing (spoken once a day) or the question asked
  const log = el.querySelector("[data-log]");
  S.log.forEach((x) => log.insertAdjacentHTML("beforeend", x.html));
  bindChartTips(log);
  renderSuggestions(S.log.length ? S.lastSuggestions || [] : []);
  if (question) ask(question);
  else if (!S.log.some((x) => x.html.includes('class="ai-msg ai"'))) { // no answer yet (e.g. only failed tries): brief again
    const first = ls.get("stm_ai_brief", "") !== todayKey();
    ask(S.lang === "ta-IN" ? "இன்றைய நிலவரம்" : "Today's briefing", { intent: "today", silent: true, mute: !first });
    ls.set("stm_ai_brief", todayKey());
  }
  scrollEnd();
  if (!speechSupported()) status("Voice works in Chrome or Edge — you can type your question.");
}

function scrollEnd() { const log = S.m?.el.querySelector("[data-log]"); if (log) log.scrollTop = log.scrollHeight; }

function add(html) {
  S.log.push({ html });
  if (S.log.length > 60) S.log.shift();
  const log = S.m?.el.querySelector("[data-log]");
  if (log) { log.insertAdjacentHTML("beforeend", html); bindChartTips(log.lastElementChild); scrollEnd(); }
}

/** Asks the assistant. opts: voice (spoken question), alts (other hearings), intent / pick (a tapped choice),
 *  teach (remember that this wording meant that), silent (no question bubble), mute (do not read aloud). */
export async function ask(text, opts = {}) {
  if (!text || S.busy) return;
  S.busy = true;
  S.voiceTurn = !!opts.voice;
  stopSpeaking();
  if (!opts.silent) add(`<div class="ai-msg me"><div class="ai-bubble">${esc(text)}</div></div>`);
  const log = S.m?.el.querySelector("[data-log]");
  log?.insertAdjacentHTML("beforeend", `<div class="ai-msg ai" data-thinking><div class="ai-av">${AI_ICON}</div><div class="ai-bubble"><span class="ai-dots"><i></i><i></i><i></i></span> <span class="muted small">Analysing…</span></div></div>`);
  scrollEnd();
  status("");
  try {
    if (opts.teach) api.post("/api/agent/teach", { text, intent: opts.teach, lang: S.lang }).catch(() => {});
    const d = await api.post("/api/agent/ask", { text, lang: S.lang, context: S.ctx, page: location.hash || "#/", intent: opts.intent || opts.teach || undefined,
      pick: opts.pick || undefined, alts: opts.alts || undefined });
    log?.querySelector("[data-thinking]")?.remove();
    S.ctx = d.context || {};
    const r = d.reply, u = d.understood || {};
    // learning by itself: a question it did not get, followed soon by one it did → the first meant the same
    if (!u.intent) { S.misses++; S.lastMiss = { text, at: Date.now() }; }
    else {
      S.misses = 0;
      if (S.lastMiss && Date.now() - S.lastMiss.at < 90000 && TEACHABLE.has(u.intent) && !opts.intent && !opts.teach && S.lastMiss.text !== text) {
        api.post("/api/agent/teach", { text: S.lastMiss.text, intent: u.intent, lang: S.lang }).catch(() => {});
      }
      S.lastMiss = null;
    }
    if (opts.teach) toast("Learned — I will understand that next time");
    add(replyHTML(r, u));
    S.lastSuggestions = r.suggestions || [];
    renderSuggestions(S.lastSuggestions);
    if (r.navigate) {
      if (!opts.mute) speak(r);
      S.navigating = true;
      S.m?.close();
      setTimeout(() => { location.hash = r.navigate; }, 0);
      return;
    }
    if (opts.mute) return;
    speak(r, () => {
      // a spoken conversation keeps going: listen again after the answer (not after two misses in a row)
      if (S.m && S.voiceTurn && S.misses < 2 && !S.rec) listen();
    });
  } catch (e) {
    log?.querySelector("[data-thinking]")?.remove();
    // shown once, not kept in the conversation (so it does not come back after the problem is fixed)
    const msg = e.status === 404
      ? "The app server is running an older version without the AI assistant. Close the app's black window, run npm start again, then press Ctrl+F5."
      : e.status === 0 ? "Cannot reach the app server. Check that it is running, then try again."
        : e.message || "Something went wrong. Please try again.";
    if (log) { log.insertAdjacentHTML("beforeend", `<div class="ai-msg ai"><div class="ai-av">${AI_ICON}</div><div class="ai-bubble error">${icon("alert")} <span>${esc(msg)}</span><button type="button" class="btn btn-sm" data-retry>${icon("refresh")} Try again</button></div></div>`); scrollEnd(); }
    const retry = log?.querySelector(".ai-msg:last-child [data-retry]");
    retry?.addEventListener("click", () => { retry.closest(".ai-msg").remove(); ask(text, { ...opts, silent: true }); });
  } finally {
    S.busy = false;
  }
}

// what each tappable item does (ids keep growing, so buttons in earlier answers still work)
const registry = new Map();
let regId = 0;
function keep(obj) { regId++; registry.set(regId, obj); if (registry.size > 1500) registry.delete(registry.keys().next().value); return regId; }

function replyHTML(r, u) {
  const tag = [u.label, u.period, u.customer, u.product].filter(Boolean).map(esc).join(" · ");
  const cards = (r.cards || []).map(cardHTML).join("");
  const actions = (r.actions || []).map(actionHTML).join("");
  const id = keep({ replay: r });
  return `<div class="ai-msg ai"><div class="ai-av">${AI_ICON}</div><div class="ai-bubble" lang="${r.lang === "ta" ? "ta" : "en"}">
    ${tag ? `<div class="ai-tag">${tag}</div>` : ""}
    <p class="ai-say">${esc(r.say)}</p>${cards}
    ${actions ? `<div class="ai-actions">${actions}</div>` : ""}
    <button class="ai-replay" type="button" data-k="${id}" aria-label="Read aloud" title="Read aloud">${SPEAKER}</button>
  </div></div>`;
}

function actionHTML(a) {
  const ic = icon(a.icon || "right");
  if (a.pdf) return `<button class="btn btn-sm ai-wa" type="button" data-k="${keep({ pdf: a.pdf })}">${ic} ${esc(a.label)}</button>`;
  if (a.wa) return `<a class="btn btn-sm ai-wa" href="${esc(whatsappLink(a.wa.phone, a.wa.text))}" target="_blank" rel="noopener">${ic} ${esc(a.label)}</a>`;
  if (a.href && a.href.startsWith("tel:")) return `<a class="btn btn-sm" href="${esc(a.href)}">${ic} ${esc(a.label)}</a>`;
  return `<button class="btn btn-sm" type="button" data-k="${keep({ href: a.href })}">${ic} ${esc(a.label)}</button>`;
}

function cardHTML(c) {
  if (c.type === "stats") {
    return `<div class="ai-stats">${c.items.map((x) => `<div class="ai-stat ${x.tone ? "t-" + esc(x.tone) : ""}"><span>${esc(x.label)}</span><b>${esc(x.value)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</div>`).join("")}</div>`;
  }
  if (c.type === "list") {
    return `<div class="ai-card"><div class="ai-card-h">${esc(c.title || "")}</div>${c.rows.map((x) => {
      const tap = x.href || x.ask || x.pick ? keep({ href: x.href, ask: x.ask, pick: x.pick }) : 0;
      const wa = x.wa && x.wa.phone ? `<a class="ai-row-wa" href="${esc(whatsappLink(x.wa.phone, x.wa.text))}" target="_blank" rel="noopener" aria-label="WhatsApp reminder" title="WhatsApp reminder">${icon("chat")}</a>` : "";
      const inner = `<span class="ai-row-main"><span class="ai-row-t">${esc(x.title)}</span>${x.sub ? `<span class="ai-row-s">${esc(x.sub)}</span>` : ""}</span>${x.value ? `<span class="ai-row-v">${esc(x.value)}</span>` : ""}`;
      return `<div class="ai-row ${x.tone ? "t-" + esc(x.tone) : ""}">${tap ? `<button type="button" class="ai-row-btn" data-k="${tap}">${inner}${icon("right")}</button>` : `<div class="ai-row-btn static">${inner}</div>`}${wa}</div>`;
    }).join("")}</div>`;
  }
  if (c.type === "bars") return `<div class="ai-card"><div class="ai-card-h">${esc(c.title || "")}</div>${barChart(c.data, { fmt: inr0, height: 170 })}</div>`;
  if (c.type === "tips") return `<div class="ai-card"><div class="ai-card-h">${icon("sparkles")} ${esc(c.title || "")}</div><ul class="ai-tips">${c.items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>`;
  if (c.type === "steps") return `<div class="ai-card"><div class="ai-card-h">${esc(c.title || "")}</div><ol class="ai-steps">${c.items.map((t) => `<li>${esc(t)}</li>`).join("")}</ol></div>`;
  return "";
}

function renderSuggestions(list) {
  const box = S.m?.el.querySelector("[data-sugg]");
  if (!box) return;
  box.innerHTML = (list || []).map((s) => `<button type="button" class="chip sm" data-k="${keep({ ask: s.ask, teach: s.teach })}">${esc(s.label)}</button>`).join("");
}

function go(href) {
  if (!href) return;
  S.navigating = true;
  S.m?.close();
  setTimeout(() => { location.hash = href; }, 0);
}

// the estimate / invoice PDF to the customer on WhatsApp (same message as the document page)
function sendPdf(p) {
  const st = store.meta?.settings || {};
  const sign = `— ${st.company_name || ""}${st.phones ? ", " + st.phones : ""}`;
  const inv = p.kind === "invoice";
  const text = inv
    ? `Dear ${p.name}, thank you for your purchase. Invoice ${p.number} dated ${fdate(p.date)}: total ${inr(p.total)}, paid ${inr(p.paid || 0)}, balance ${inr(p.balance || 0)}. ${sign}`
    : `Dear ${p.name}, please find our quotation ${p.number} dated ${fdate(p.date)} for ${inr(p.total)} (incl. GST)${p.valid_until ? `, valid till ${fdate(p.valid_until)}` : ""}. ${sign}`;
  whatsappPdf({ url: `/api/pdf/${p.kind}/${p.id}`, filename: `${inv ? "Invoice" : "Quotation"}_${String(p.number).replaceAll("/", "-")}.pdf`,
    phone: p.phone, name: p.name, text, what: inv ? "invoice" : "quotation" });
}

function onLogClick(e) {
  const b = e.target.closest("[data-k]");
  if (!b) return;
  const x = registry.get(Number(b.dataset.k));
  if (!x) return;
  e.preventDefault();
  if (x.replay) { S.voiceTurn = false; speak(x.replay); return; }
  if (x.pdf) { sendPdf(x.pdf); return; }
  if (x.href) { go(x.href); return; }
  if (x.teach) { ask(x.ask, { teach: x.teach }); return; }
  if (x.ask) ask(x.ask, { pick: x.pick });
}

// ---------------------------------------------------------------- speech in
function phrases() {
  const names = vocabulary("name").slice(0, 120);
  const products = (store.catalog?.products || []).map((p) => p.name).slice(0, 120);
  const words = S.lang === "ta-IN"
    ? ["விற்பனை", "வசூல்", "பாக்கி", "மதிப்பீடு", "பில்", "விலை", "இன்று", "நேற்று", "இந்த மாதம்", "போன மாதம்", "ஜிஎஸ்டி"]
    : ["sales", "collection", "balance", "dues", "estimate", "estimates", "bill", "bills", "price", "GST", "today", "yesterday", "this month", "last month", "top products", "who owes money", "open"];
  return [...words, ...names, ...products];
}
function setMic(on) {
  const b = S.m?.el.querySelector("[data-mic]");
  if (!b) return;
  b.classList.toggle("on", on);
  if (!on) b.classList.remove("metered");
  b.setAttribute("aria-label", on ? "Stop listening" : "Speak");
}
/** The mic's ring follows the voice (desktop Chrome): plain to see that the microphone hears. */
function level(v) {
  const b = S.m?.el.querySelector("[data-mic].on");
  if (b) { b.classList.add("metered"); b.style.setProperty("--lvl", v.toFixed(3)); }
}
function stopListening() { const r = S.rec; S.rec = null; setMic(false); try { r?.stop(); } catch {} }
function listen() {
  if (!S.m) return;
  if (!speechSupported()) { status("Voice works in Chrome or Edge — please type your question."); return; }
  stopSpeaking();
  const inp = S.m.el.querySelector("[name=q]");
  status(S.lang === "ta-IN" ? "கேட்கிறேன்… பேசுங்கள்" : "Listening… speak now");
  setMic(true);
  let failed = false;
  S.rec = startListening({
    lang: S.lang, continuous: false, phrases: phrases(),
    // the other language at the same time: a question in Tamil with English chosen (or the other way) is still answered
    alsoLang: bothLanguages() ? (S.lang === "ta-IN" ? "en-IN" : "ta-IN") : "",
    onLevel: level, onHint: (msg) => status(msg),
    onText: (final, interim) => { inp.value = (final + " " + (interim || "")).trim(); },
    onError: (msg) => { failed = true; status(msg); },
    onEnd: (final, alts) => {
      const was = S.rec;
      S.rec = null; setMic(false);
      if (!was) return; // stopped by the person
      inp.value = "";
      const t = String(final || "").trim();
      // the server takes the first hearing that makes sense: the chosen language's guesses, then the other language's
      const own = (alts || []).filter((a) => !a.extra).map((a) => a.text), other = (alts || []).filter((a) => a.extra).map((a) => a.text);
      const more = [...new Set([...own.slice(0, 3), ...other.slice(0, 2)])].filter((a) => a && a !== t).slice(0, 4);
      if (t) { status(""); ask(t, { voice: true, alts: more }); }
      else if (!failed) status(S.lang === "ta-IN" ? "எதுவும் கேட்கவில்லை. மைக்கைத் தொட்டு பேசுங்கள்." : "Did not hear anything. Tap the mic and speak.");
    },
  });
  if (!S.rec) setMic(false);
}

// ---------------------------------------------------------------- Home: AI highlights
export async function renderHighlights(box) {
  if (!box) return;
  box.innerHTML = `<div class="card ai-home"><div class="ai-home-h"><span class="ai-badge">${AI_ICON}</span><h2>AI highlights · today</h2></div><div class="ai-home-list"><div class="skeleton" style="height:44px"></div></div></div>`;
  try {
    const d = await api.get("/api/agent/insights?lang=" + (S.lang === "ta-IN" ? "ta-IN" : "en-IN"));
    if (!box.isConnected) return;
    box.innerHTML = `<div class="card ai-home">
      <div class="ai-home-h"><span class="ai-badge">${AI_ICON}</span><h2>AI highlights · today</h2>
        <button class="btn btn-sm btn-primary" type="button" data-ai-open>${icon("mic")} Ask AI</button></div>
      <div class="ai-home-list">${d.items.map((x, i) => `<button type="button" class="ai-hl ${x.tone ? "t-" + esc(x.tone) : ""}" data-i="${i}">${icon(x.icon || "info")}<span>${esc(x.text)}</span>${icon("right")}</button>`).join("")}</div>
    </div>`;
    box.querySelector("[data-ai-open]").addEventListener("click", () => openAgent());
    box.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", () => openAgent({ ask: d.items[Number(b.dataset.i)].ask })));
  } catch { box.innerHTML = ""; }
}
