// Floating mic + pen buttons on the focused field, so voice, handwriting and keyboard
// can all fill the SAME field. Works on any text / number / phone / email input or textarea.
import { icon } from "./icons.js";
import { openHandwritingPad } from "./handwriting.js";
import { startListening, speechSupported } from "./assistant.js";
import { toast } from "./ui.js";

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
  rec = startListening({
    lang: localStorage.getItem("stm_voice_lang") || "en-IN", continuous: false,
    onText: () => {},
    onEnd: (text) => {
      btn.classList.remove("live"); rec = null;
      if (!text) return;
      if (el.type === "tel") setValue(el, text.replace(/\D/g, "").slice(-10));
      else if (numeric) { const n = spokenNumber(text); if (n) setValue(el, n); else toast("Did not catch a number — please try again", "err"); }
      else if (el.type === "email") setValue(el, text.toLowerCase().replace(/\s+at\s+/g, "@").replace(/\s+dot\s+/g, ".").replace(/\s/g, ""));
      else setValue(el, text, true);
      el.focus();
    },
    onError: (msg) => { btn.classList.remove("live"); rec = null; toast(msg, "err"); },
  });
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
  window.addEventListener("scroll", () => target && place(), true);
  window.addEventListener("resize", () => target && place());
}
