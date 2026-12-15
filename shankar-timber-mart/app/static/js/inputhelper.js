// Floating mic + pen buttons on the focused field, so voice, handwriting and keyboard
// can all fill the SAME field. Works on any text / number / phone / email input or textarea.
import { icon } from "./icons.js";
import { openHandwritingPad } from "./handwriting.js";
import { startListening, speechSupported } from "./assistant.js";
import { toast } from "./ui.js";
import * as brain from "./voicebrain.js";
import { vocabulary } from "./voicelearn.js";
import { bothLanguages } from "./mic.js";

const TYPES = new Set(["text", "tel", "number", "email", "search", ""]);
let pill = null, target = null, rec = null;

const SMALLNUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000 };
function spokenNumber(text) {
  const t = text.toLowerCase().replace(/,/g, "");
  const digits = t.match(/\d+(\.\d+)?/);
  if (digits) return digits[0];
  let total = 0, cur = 0, seen = false;
  for (const w of t.split(/[\s-]+/)) {
    if (!(w in SMALLNUM)) continue;
    seen = true;
    const v = SMALLNUM[w];
    if (v === 100) cur = (cur || 1) * 100;
    else if (v === 1000) { total += (cur || 1) * 1000; cur = 0; }
    else cur += v;
  }
  return seen ? String(total + cur) : "";
}

function eligible(el) {
  if (!el || el.dataset?.nohelper !== undefined || el.closest?.("[data-nohelper]")) return false;
  if (el.tagName === "TEXTAREA") return true;
  return el.tagName === "INPUT" && TYPES.has(el.getAttribute("type") || "") && !el.readOnly && !el.disabled;
}

function ensurePill() {
  if (pill) return pill;
  pill = document.createElement("div");
  pill.className = "helper-pill";
  pill.innerHTML = `<button type="button" data-h="mic" title="Speak into this box" aria-label="Speak into this box">${icon("mic")}</button>
    <button type="button" data-h="pen" title="Write by hand" aria-label="Write by hand">${icon("pen")}</button>`;
  pill.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus on the field
  pill.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !target) return;
    if (b.dataset.h === "mic") dictate(b);
    else handwrite();
  });
  document.body.appendChild(pill);
  return pill;
}

function place() {
  if (!pill || !target || !target.isConnected) { hide(); return; }
  const r = target.getBoundingClientRect();
  if (r.width < 150 || r.bottom < 0 || r.top > window.innerHeight) { pill.style.display = "none"; return; }
  pill.style.display = "flex";
  const ph = pill.offsetHeight || 46, pw = pill.offsetWidth || 96;
  const top = target.tagName === "TEXTAREA" ? r.top + 6 : r.top + (r.height - ph) / 2;
  pill.style.left = window.scrollX + r.right - pw - 5 + "px";
  pill.style.top = window.scrollY + top + "px";
}
function hide() { if (pill) pill.style.display = "none"; if (target) target.classList.remove("has-helper"); target = null; }

function setValue(el, value, append) {
  const v = append && el.value && el.tagName === "TEXTAREA" ? el.value.trimEnd() + " " + value : value;
  el.value = v;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function dictate(btn) {
  if (rec) { rec.stop(); return; }
  if (!speechSupported()) { toast("Voice input works in Chrome or Edge. Please type or use the pen.", "err"); return; }
  const el = target;
  const numeric = el.type === "number" || el.type === "tel" || el.inputMode === "numeric" || el.inputMode === "decimal";
  btn.classList.add("live");
  const field = el.name || "";
  const long = field === "address" || field === "delivery_address" || el.tagName === "TEXTAREA";
  const startedWith = el.type === "tel" && /^\d{1,9}$/.test(el.value) ? el.value : ""; // the first part of a number said before
  const lang = localStorage.getItem("stm_voice_lang") || "en-IN";
  rec = startListening({
    lang, continuous: false,
    alsoLang: bothLanguages() ? (lang === "ta-IN" ? "en-IN" : "ta-IN") : "", // a number said in the other language
    onLevel: (v) => { if (rec) { btn.classList.add("metered"); btn.style.setProperty("--lvl", v.toFixed(3)); } },
    silenceMs: el.type === "tel" ? 1800 : long ? 2000 : 0, // numbers and addresses: keep listening through short pauses
    doneWhen: el.type === "tel" ? (t) => !!brain.parsePhone(t, { partial: startedWith }).value : null,
    keepAlive: el.type === "tel" || long, // phones that stop at the first pause listen on
    onText: () => {},
    onEnd: (text, alts = []) => {
      btn.classList.remove("live", "metered"); rec = null;
      if (!text) return;
      fillFromSpeech(el, field, numberHeard(el, field, text, alts, startedWith), numeric, startedWith);
      el.focus();
    },
    onError: (msg) => { btn.classList.remove("live", "metered"); rec = null; toast(msg, "err"); },
  });
}

/** A mobile number, pincode or quantity: the first hearing that is one — the chosen language's, else the other's
 *  (digits said in Tamil with English chosen). Any other box: what was heard. */
function numberHeard(el, field, text, alts, partial) {
  const isPhone = el.type === "tel" || /^(phone|whatsapp|mobile)$/.test(field);
  const isNum = el.type === "number" || el.inputMode === "numeric" || el.inputMode === "decimal";
  const ok = isPhone ? (t) => !!brain.parsePhone(t, { partial }).value
    : field === "pincode" ? (t) => brain.phoneDigits(t).length >= 6
      : isNum ? (t) => brain.numbersIn(t, "size").length > 0 : null;
  if (!ok || ok(text)) return text;
  return alts.find((a) => a.extra && ok(a.text))?.text || text;
}

/** What was said, understood for this kind of box: a name without "my name is", a mobile number from spoken digits,
 *  an address (its town and pincode go to their own boxes when those are empty), a town, a number. */
function fillFromSpeech(el, field, text, numeric, partial = "") {
  const other = (n) => el.form?.querySelector(`[name="${n}"]`);
  const fail = (msg) => toast(msg, "err");
  const customerForm = !!other("phone"); // a person's name / town / address only in a customer's details
  if (!customerForm && /^(name|city|address|delivery_address)$/.test(field)) { setValue(el, text, true); return; }
  if (el.type === "tel" || /^(phone|whatsapp|mobile)$/.test(field)) {
    const r = brain.parsePhone(text, { partial });
    if (r.value) setValue(el, r.value); else if (r.partial) { setValue(el, r.partial); fail(`${r.error} — tap the mic again`); } else fail(r.error);
  } else if (field === "pincode") {
    const d = brain.phoneDigits(text).slice(0, 6);
    if (d.length === 6) setValue(el, d); else fail("Please say the 6-digit pincode");
  } else if (field === "name") {
    const r = brain.parseName(text, { known: vocabulary("name") });
    if (r.value) setValue(el, r.value); else fail(r.error);
  } else if (field === "city") {
    const r = brain.parseCity(text, { known: vocabulary("city") });
    if (r.value) setValue(el, r.value); else fail(r.error);
  } else if (field === "address" || field === "delivery_address") {
    const r = brain.parseAddress(text, { known: vocabulary("city") });
    if (!r.value) { fail(r.error); return; }
    setValue(el, r.value, true);
    for (const [k, v] of Object.entries(r.also || {})) { const o = other(k === "phone" ? "phone" : k); if (o && !o.value && v) setValue(o, v); }
  } else if (numeric) {
    const n = brain.numbersIn(text, "size")[0];
    if (n != null) setValue(el, String(n)); else fail("Did not catch a number — please try again");
  } else if (el.type === "email") setValue(el, text.toLowerCase().replace(/\s+at\s+/g, "@").replace(/\s+dot\s+/g, ".").replace(/\s/g, ""));
  else setValue(el, text, true);
}

function handwrite() {
  const el = target;
  const numeric = el.type === "number" || el.type === "tel" || el.inputMode === "numeric" || el.inputMode === "decimal";
  const label = el.closest(".field")?.querySelector("label")?.childNodes[0]?.textContent?.trim() || el.placeholder || "Write here";
  openHandwritingPad({
    title: label, initial: el.type === "number" ? "" : el.value, mode: numeric ? "digits" : "all",
    onDone: (text) => {
      let v = text;
      if (el.type === "number") v = (text.match(/\d+(\.\d+)?/) || [""])[0];
      if (el.type === "tel") v = text.replace(/\D/g, "");
      if (el.type === "email") v = text.toLowerCase().replace(/\s/g, "");
      setValue(el, v);
      el.focus();
    },
  });
}

export function initInputHelper() {
  document.addEventListener("focusin", (e) => {
    const el = e.target;
    if (pill && pill.contains(el)) return;
    if (!eligible(el)) { if (!el.closest?.(".modal") || !pill) hide(); return; }
    if (target && target !== el) target.classList.remove("has-helper");
    target = el;
    el.classList.add("has-helper");
    ensurePill();
    place();
  });
  document.addEventListener("focusout", (e) => {
    setTimeout(() => {
      const a = document.activeElement;
      if (a === target || (pill && pill.contains(a)) || rec) return;
      if (document.querySelector(".hw-pad")) return;
      hide();
    }, 120);
  });
  // re-place the mic/pen pill at most once per frame while scrolling (passive: never delays the scroll itself)
  let queued = false;
  const follow = () => {
    if (!target || queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (target) place(); });
  };
  window.addEventListener("scroll", follow, { capture: true, passive: true });
  window.addEventListener("resize", follow, { passive: true });
  window.visualViewport?.addEventListener("resize", follow, { passive: true });
}
