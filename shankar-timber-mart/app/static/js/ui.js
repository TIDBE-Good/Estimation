// Shared UI helpers: escaping, formatting, toasts, modals, form fields, states.
import { api } from "./api.js";
import { icon } from "./icons.js";

export const store = { user: null, meta: null, catalog: null, weakPassword: false };

export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function inr(n, withSymbol = true) {
  const v = Number(n || 0);
  const s = v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (withSymbol ? "₹" : "") + s;
}
export function inr0(n) { return "₹" + Math.round(Number(n || 0)).toLocaleString("en-IN"); }
export function num(n, max = 3) { return Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: max }); }
export function fdate(s) { if (!s) return ""; const [y, m, d] = String(s).slice(0, 10).split("-"); return `${d}-${m}-${y}`; }
export function fdatetime(s) { if (!s) return ""; return `${fdate(s)} ${String(s).slice(11, 16)}`; }
export function today() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
export function nowTime() { const d = new Date(); return d.toTimeString().slice(0, 5); }
export function addDays(dateStr, n) { const d = new Date(dateStr + "T00:00:00"); d.setDate(d.getDate() + n); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
export function monthStart() { return today().slice(0, 8) + "01"; }
export function uid() { return (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(16).slice(2)); }
export function debounce(fn, ms = 300) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export function initials(name) { return String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase(); }
export const isAdmin = () => store.user?.role === "admin";
export const can = (perm) => isAdmin() || !!store.user?.[perm];

const STATUS_LABEL = { open: "Open", converted: "Billed", cancelled: "Cancelled", unpaid: "Unpaid", partial: "Part paid", paid: "Paid", advance: "Advance", none: "No advance", void: "Void" };
export function badge(status, label) { return `<span class="badge ${esc(status)}">${esc(label || STATUS_LABEL[status] || status)}</span>`; }

// ---------------------------------------------------------------- toast
export function toast(msg, kind = "") {
  let box = document.querySelector(".toasts");
  if (!box) { box = document.createElement("div"); box.className = "toasts"; box.setAttribute("role", "status"); document.body.appendChild(box); }
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.innerHTML = `${icon(kind === "err" ? "alert" : kind === "ok" ? "ok" : "info")}<span>${esc(msg)}</span>`;
  box.appendChild(el);
  setTimeout(() => el.remove(), kind === "err" ? 6000 : 3200);
}
export function errToast(e) { toast(e?.message || String(e), "err"); }

// ---------------------------------------------------------------- modal
const openModals = [];
export function modal({ title, body, foot = "", size = "", onClose } = {}) {
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal-head"><h2>${title}</h2><button class="btn btn-ghost btn-icon" data-close aria-label="Close">${icon("x")}</button></div>
    <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ""}</div>`;
  document.body.appendChild(back);
  const m = { el: back.querySelector(".modal"), back, close };
  function close(result) {
    if (!back.isConnected) return;
    back.remove();
    openModals.splice(openModals.indexOf(m), 1);
    onClose && onClose(result);
  }
  back.addEventListener("mousedown", (e) => { if (e.target === back) m._downOnBack = true; });
  back.addEventListener("click", (e) => { if (e.target === back && m._downOnBack) close(); m._downOnBack = false; });
  back.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => close()));
  openModals.push(m);
  setTimeout(() => { const f = m.el.querySelector("[autofocus]") || m.el.querySelector(".modal-body input:not([type=hidden]):not([type=checkbox]), .modal-body select, .modal-body textarea"); if (f && window.innerWidth > 640) f.focus(); }, 30);
  return m;
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && openModals.length) openModals[openModals.length - 1].close(); });
export function closeAllModals() { [...openModals].forEach((m) => m.close()); }

export function confirmDialog({ title = "Are you sure?", message = "", ok = "Yes", danger = false, reason = false, reasonLabel = "Reason" }) {
  return new Promise((resolve) => {
    const m = modal({
      title: esc(title), size: "narrow",
      body: `<p style="margin-top:0">${message}</p>${reason ? field({ name: "reason", label: reasonLabel, required: reason === "required", type: "textarea" }) : ""}`,
      foot: `<button class="btn" data-close>${icon("x")} Cancel</button><button class="btn ${danger ? "btn-danger" : "btn-primary"}" data-ok>${icon("check")} ${esc(ok)}</button>`,
      onClose: (r) => resolve(r ?? null),
    });
    m.el.querySelector("[data-ok]").addEventListener("click", () => {
      const r = m.el.querySelector("[name=reason]");
      if (reason === "required" && r && !r.value.trim()) { setFieldError(m.el, "reason", "Please enter a reason"); return; }
      m.close({ ok: true, reason: r ? r.value.trim() : "" });
    });
  });
}

// ---------------------------------------------------------------- fields
export function field({ name, label, labelTa = "", type = "text", value = "", required = false, placeholder = "", hint = "", options = null, attrs = "", full = false, inputmode = "" }) {
  const id = "f_" + name.replace(/\W/g, "_") + "_" + Math.random().toString(36).slice(2, 6);
  let control;
  if (type === "textarea") control = `<textarea class="input" id="${id}" name="${esc(name)}" placeholder="${esc(placeholder)}" ${attrs}>${esc(value)}</textarea>`;
  else if (type === "select") control = `<select class="input" id="${id}" name="${esc(name)}" ${attrs}>${(options || []).map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(l)}</option>`; }).join("")}</select>`;
  else control = `<input class="input" id="${id}" name="${esc(name)}" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${inputmode ? `inputmode="${inputmode}"` : ""} ${type === "number" ? 'step="any"' : ""} ${attrs}>`;
  return `<div class="field ${full ? "full" : ""}" data-field="${esc(name)}"><label for="${id}" class="${required ? "req" : ""}">${esc(label)}${labelTa ? `<small class="ta" lang="ta">${esc(labelTa)}</small>` : ""}</label>${control}${hint ? `<div class="hint">${hint}</div>` : ""}<div class="field-error" hidden></div></div>`;
}

// ---------------------------------------------------------------- New Estimate section tabs (New Estimate | Customers)
/** The tab bar at the top of the New Estimate section. active: "newEstimate" | "customers". */
export function sectionTabsHTML(active) {
  const tab = (key, href, ic, en, ta) => `<a class="section-tab" href="${href}" ${key === active ? 'aria-current="page"' : ""}>
    ${icon(ic)}<span>${en}<small class="ta" lang="ta">${ta}</small></span></a>`;
  return `<nav class="section-tabs" aria-label="New Estimate section">
    ${tab("newEstimate", "#/estimates/new", "plus", "New Estimate", "புதிய மதிப்பீடு")}
    ${tab("customers", "#/customers", "users", "Customers", "வாடிக்கையாளர்கள்")}
  </nav>`;
}

/** Phones (and "reduce motion"): jump straight to a place — feels faster and buttons do not move while tapping. */
export const scrollMode = () => (window.matchMedia?.("(max-width: 640px), (prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

// ---------------------------------------------------------------- number-only boxes
/**
 * Keeps only what a number box may hold. kind: "phone" (10-digit mobile, or 11 digits for a landline starting 0),
 * "phones" (several numbers separated by commas), or a digit count such as "6" for a pincode.
 */
export function digitsOnly(value, kind = "phone") {
  const v = String(value ?? "");
  if (kind === "phones") return v.replace(/[^\d, ]/g, "").replace(/ {2,}/g, " ").replace(/,{2,}/g, ",");
  let d = v.replace(/\D/g, "");
  if (kind === "phone") {
    if (d.length === 12 && d.startsWith("91")) d = d.slice(2); // pasted +91 98765 43210
    return d.slice(0, d.startsWith("0") ? 11 : 10);
  }
  const max = Number(kind);
  return max > 0 ? d.slice(0, max) : d;
}
/** Attributes for a number-only box (used with <input> and field({ attrs })). */
export const digitAttrs = (kind = "phone") => `data-digits="${kind}" inputmode="numeric" ${kind === "phones" ? "" : 'pattern="[0-9]*"'} autocomplete="off"`;

// every <input data-digits> in the app drops letters and symbols as they are typed or pasted
document.addEventListener("input", (e) => {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || !el.dataset.digits) return;
  const clean = digitsOnly(el.value, el.dataset.digits);
  if (clean === el.value) return;
  const caret = el.selectionStart ?? el.value.length;
  const kept = digitsOnly(el.value.slice(0, caret), el.dataset.digits === "phones" ? "phones" : "").length; // characters left before the caret
  el.value = clean;
  try { const pos = Math.min(kept, clean.length); el.setSelectionRange(pos, pos); } catch { /* some input types do not support it */ }
});

export function formData(root) {
  const out = {};
  root.querySelectorAll("input[name], select[name], textarea[name]").forEach((el) => {
    if (el.type === "checkbox") out[el.name] = el.checked;
    else if (el.type === "radio") { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value.trim();
  });
  return out;
}

export function clearErrors(root) {
  root.querySelectorAll(".field-error").forEach((e) => { e.hidden = true; e.textContent = ""; });
  root.querySelectorAll(".invalid").forEach((e) => e.classList.remove("invalid"));
}
export function setFieldError(root, name, msg) {
  const f = root.querySelector(`[data-field="${CSS.escape(name)}"]`);
  if (!f) return false;
  const e = f.querySelector(".field-error");
  e.textContent = msg; e.hidden = false;
  const inp = f.querySelector(".input");
  if (inp) { inp.classList.add("invalid"); inp.focus({ preventScroll: false }); }
  f.scrollIntoView({ block: "center", behavior: scrollMode() });
  return true;
}
export function showError(root, err) {
  clearErrors(root);
  if (err?.field && setFieldError(root, err.field, err.message)) return;
  errToast(err);
}

export async function busy(btn, fn) {
  if (btn.disabled) return;
  const html = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<span class="spin"></span> Please wait…`;
  try { return await fn(); }
  finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = html; } }
}

// ---------------------------------------------------------------- page states
export const loadingHTML = (n = 4) => `<div class="page-loading" aria-busy="true">${Array.from({ length: n }, () => '<div class="skeleton"></div>').join("")}</div>`;
export const emptyHTML = (ic, title, text = "", action = "") => `<div class="empty">${icon(ic)}<h3>${esc(title)}</h3><p>${text}</p>${action}</div>`;
export const errorHTML = (e) => `<div class="error-box">${icon("alert")}<div>${esc(e?.message || e)}<div class="small" style="margin-top:6px;font-weight:500">Check the connection and <a href="javascript:location.reload()">reload</a>.</div></div></div>`;

export function pager(total, page, size, onGo) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return document.createElement("span");
  const div = document.createElement("div");
  div.className = "btn-row";
  div.style.marginTop = "14px";
  div.innerHTML = `<button class="btn btn-sm" ${page <= 1 ? "disabled" : ""} data-p="${page - 1}">${icon("left")} Previous</button>
    <span class="muted small">Page ${page} of ${pages} · ${total} records</span>
    <button class="btn btn-sm" ${page >= pages ? "disabled" : ""} data-p="${page + 1}">Next ${icon("right")}</button>`;
  div.querySelectorAll("[data-p]").forEach((b) => b.addEventListener("click", () => onGo(Number(b.dataset.p))));
  return div;
}

// ---------------------------------------------------------------- documents
export function printPdf(url) {
  let frame = document.querySelector("iframe.print-frame");
  if (frame) frame.remove();
  frame = document.createElement("iframe");
  frame.className = "print-frame";
  frame.title = "print";
  document.body.appendChild(frame);
  toast("Preparing print…");
  frame.onload = () => {
    try { frame.contentWindow.focus(); frame.contentWindow.print(); }
    catch { window.open(url, "_blank"); }
  };
  frame.src = url;
}

export async function sharePdf(url, filename, text) {
  try {
    const res = await fetch(url, { credentials: "same-origin" });
    if (!res.ok) throw new Error("Could not create the PDF");
    const blob = await res.blob();
    const file = new File([blob], filename, { type: "application/pdf" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: filename, text });
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("PDF downloaded — attach it in WhatsApp / email.", "ok");
  } catch (e) {
    if (e?.name !== "AbortError") errToast(e);
  }
}

export function whatsappLink(phone, text) {
  const digits = String(phone || "").replace(/\D/g, "");
  const to = digits.length === 10 ? "91" + digits : digits;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

// WhatsApp's ticks: ✓ sent (WhatsApp has it), ✓✓ delivered to the customer's phone, blue ✓✓ read by the customer
export const TICK1 = `<svg viewBox="0 0 16 11" aria-hidden="true"><path d="M1.2 6.1l3.3 3.3L11 2.3"/></svg>`;
export const TICK2 = `<svg viewBox="0 0 16 11" aria-hidden="true"><path d="M1.2 6.1l3.3 3.3L11 2.3"/><path d="M7.6 8.6l.8.8L14.9 2.3"/></svg>`;

// Send an estimate / invoice PDF to the customer on WhatsApp.
// Company WhatsApp connected (Settings → WhatsApp): "Send on WhatsApp" sends the PDF itself, with the message as its
// caption, straight from the company number — nothing to download or attach — and its ticks show here.
// Not connected: a wa.me link can only carry text, so the PDF goes through the device share sheet
// (phone: Share → WhatsApp → customer; Windows: Share → WhatsApp app), or it is downloaded and the customer's own
// chat is opened with the message ready, to attach the file with 📎.
export function whatsappPdf({ url, filename, phone, name, text, what = "PDF", kind, id }) {
  const doc = String(url || "").match(/\/api\/pdf\/(estimate|invoice)\/(\d+)/);
  kind = kind || doc?.[1];
  id = id || (doc ? Number(doc[2]) : 0);
  const Kind = what.charAt(0).toUpperCase() + what.slice(1);
  const who = name || "the customer";
  const coarse = window.matchMedia?.("(pointer: coarse)").matches;
  const digits = String(phone || "").replace(/\D/g, "").replace(/^0+/, "");
  const m = modal({
    title: `${icon("chat")} Send ${esc(what)} on WhatsApp`, size: "narrow wa-send",
    body: `<div class="wa-file"><span class="wa-file-ic">${icon("file")}</span>
        <div class="grow"><b class="wa-fname">${esc(filename)}</b><div class="small muted" data-wa-state>${icon("clock")} Preparing the PDF…</div></div>
        <button class="btn btn-sm" type="button" data-wa-retry hidden>${icon("refresh")} Try again</button></div>
      ${field({ name: "wa_phone", label: `${esc(name || "Customer")}'s WhatsApp number`, type: "tel", value: digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits, attrs: digitAttrs("phone") + ' maxlength="13"', placeholder: "10-digit mobile number" })}
      ${field({ name: "wa_text", label: "Message (sent with the PDF)", type: "textarea", value: text, attrs: 'rows="4"' })}
      <div class="wa-direct" data-direct hidden>
        <button class="btn btn-wa wa-way" type="button" data-way="direct">${icon("send")}<span><b>Send on WhatsApp</b><small data-direct-from>From the company WhatsApp, straight to ${esc(who)}</small></span></button>
        <div class="wa-sent" data-sent hidden role="status" aria-live="polite"></div>
        <button class="btn btn-ghost btn-sm wa-other" type="button" data-other aria-expanded="false">Other ways to send ${icon("right", "wa-chev")}</button>
      </div>
      <div class="wa-ways" data-ways>
        <button class="btn btn-wa wa-way" type="button" data-way="share" hidden disabled>${icon("share")}<span><b>Send PDF on WhatsApp</b><small>Choose WhatsApp, then ${esc(name || "the customer")}</small></span></button>
        <button class="btn wa-way" type="button" data-way="chat" disabled>${icon("chat")}<span><b>Open ${esc(name || "customer")}'s chat + download PDF</b><small>Then attach it with 📎 → Document</small></span></button>
      </div>
      <div class="wa-help small" data-wa-help hidden></div>`,
    foot: `<button class="btn" data-close>${icon("x")} Close</button>`,
  });
  const el = m.el;
  const $ = (s) => el.querySelector(s);
  const state = $("[data-wa-state]"), shareBtn = $('[data-way="share"]'), chatBtn = $('[data-way="chat"]'), help = $("[data-wa-help]");
  const direct = $("[data-direct]"), directBtn = $('[data-way="direct"]'), sentBox = $("[data-sent]"), ways = $("[data-ways]"),
    otherBtn = $("[data-other]");
  let file = null;
  let sentId = 0;
  let pollTimer = null;
  const showWays = (on) => {
    ways.hidden = !on;
    otherBtn.setAttribute("aria-expanded", String(on));
  };

  const number = () => {
    const d = $("[name=wa_phone]").value.replace(/\D/g, "").replace(/^0+/, "");
    if (d.length === 10) return /^[6-9]/.test(d) ? "91" + d : "";
    if (d.length === 12 && d.startsWith("91")) return /^[6-9]/.test(d.slice(2)) ? d : "";
    return d.length >= 11 && d.length <= 13 ? d : "";
  };
  const showHelp = (html) => { help.innerHTML = html; help.hidden = false; };

  async function prepare() {
    state.innerHTML = `${icon("clock")} Preparing the PDF…`;
    $("[data-wa-retry]").hidden = true;
    shareBtn.disabled = chatBtn.disabled = true;
    try {
      const res = await fetch(url, { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) {
        let msg = "Could not create the PDF";
        try { msg = (await res.json()).error || msg; } catch {}
        throw new Error(msg);
      }
      const blob = await res.blob();
      if (!blob.size) throw new Error("The PDF came back empty");
      file = new File([blob], filename, { type: "application/pdf" });
      if (!el.isConnected) return;
      state.innerHTML = `${icon("ok")} PDF ready · ${Math.max(1, Math.round(blob.size / 1024))} KB`;
      let canFiles = false;
      try { canFiles = !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch {}
      shareBtn.hidden = !canFiles;
      shareBtn.disabled = chatBtn.disabled = false;
      // phones: the share sheet sends the file straight into WhatsApp, so it is the main way;
      // computers: opening the customer's chat is surer (the Windows share list only shows WhatsApp when its app is installed)
      shareBtn.classList.toggle("btn-wa", !!coarse); chatBtn.classList.toggle("btn-wa", !coarse || !canFiles);
      if (canFiles && !coarse) { shareBtn.querySelector("small").textContent = "Windows share → WhatsApp app → the customer"; chatBtn.after(shareBtn); }
    } catch (e) {
      if (!el.isConnected) return;
      state.innerHTML = `<span style="color:var(--danger)">${icon("alert")} ${esc(e.message || "Could not create the PDF")}</span>`;
      $("[data-wa-retry]").hidden = false;
    }
  }

  shareBtn.addEventListener("click", async () => {
    if (!file) return;
    const msg = $("[name=wa_text]").value.trim();
    try {
      await navigator.share({ files: [file], text: msg });
      toast(`${what.charAt(0).toUpperCase() + what.slice(1)} shared — check it reached ${name || "the customer"} in WhatsApp`, "ok");
      m.close(true);
    } catch (e) {
      if (e?.name === "AbortError") return; // closed the share sheet: stay here so they can try again
      showHelp(`${icon("info")} This device could not share the file directly. Use <b>Open chat + download PDF</b> instead.`);
      shareBtn.hidden = true; chatBtn.classList.add("btn-wa");
    }
  });

  chatBtn.addEventListener("click", () => {
    if (!file) return;
    const to = number();
    const input = $("[name=wa_phone]");
    if (!to) { setFieldError(el, "wa_phone", "Enter the customer's 10-digit WhatsApp number"); input.focus(); return; }
    clearErrors(el);
    const msg = $("[name=wa_text]").value.trim();
    // open the chat first (keeps the click's popup permission), then save the PDF
    window.open(`https://wa.me/${to}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    showHelp(`${icon("ok")} <b>${esc(filename)}</b> is saved in Downloads and ${esc(name || "the customer")}'s chat is open.<br>
      In the chat: tap <b>📎 (attach) → Document</b> and pick the file${coarse ? "" : " — or drag it from Downloads into the chat"} → Send.`);
    toast("PDF downloaded — attach it in the WhatsApp chat", "ok");
  });
  $("[data-wa-retry]").addEventListener("click", prepare);

  // ---- straight from the company WhatsApp
  async function checkDirect() {
    if (!kind || !id) return;
    try {
      const st = await api.get("/api/followups/wa-status");
      if (!el.isConnected || !st.ready || sentId) return;
      direct.hidden = false;
      if (st.me) $("[data-direct-from]").textContent = `From the company WhatsApp (+${st.me}), straight to ${who}`;
      showWays(false);
    } catch { /* no WhatsApp from the app: the other ways stay */ }
  }
  otherBtn.addEventListener("click", () => showWays(ways.hidden));

  function drawSent(m) {
    const to = esc(phoneShown());
    let html;
    if (m.status === "failed") {
      html = `<span class="wa-sent-st bad">${icon("alert")} <b>Not sent:</b> ${esc(m.error || "WhatsApp could not send it")}</span>`;
    } else if (m.ack >= 3) {
      html = `<span class="fu-tick wa read" aria-hidden="true">${TICK2}</span> <b>Read</b> by ${esc(who)}`;
    } else if (m.ack === 2) {
      html = `<span class="fu-tick wa" aria-hidden="true">${TICK2}</span> <b>Delivered</b> to ${esc(who)}'s phone`;
    } else if (m.ack === 1) {
      html = `<span class="fu-tick wa" aria-hidden="true">${TICK1}</span> <b>Sent</b> to ${to}`;
    } else {
      html = `${icon("clock")} ${m.ready === false ? "Waiting for WhatsApp to connect — it goes as soon as it is" : `Sending to ${to}…`}`;
    }
    sentBox.innerHTML = `<div class="wa-sent-file">${icon("file")} <b>${esc(filename)}</b></div><div>${html}</div>`;
    sentBox.classList.toggle("bad", m.status === "failed");
    sentBox.hidden = false;
  }
  let shownPhone = "";
  const phoneShown = () => (shownPhone ? `+91 ${shownPhone.slice(2, 7)} ${shownPhone.slice(7)}` : "the customer");

  async function follow() {
    clearTimeout(pollTimer);
    if (!el.isConnected || !sentId) return;
    let m = null;
    try { m = await api.get(`/api/followups/messages/${sentId}`); } catch { /* try again shortly */ }
    if (!el.isConnected) return;
    if (m) {
      drawSent(m);
      if (m.status === "failed") {         // let them try again, or another way
        directBtn.hidden = false; directBtn.disabled = false;
        directBtn.querySelector("b").textContent = "Try again";
        showWays(true);
        return;
      }
      if (m.ack >= 3) return;              // read: nothing more will change
    }
    pollTimer = setTimeout(follow, document.hidden ? 10000 : m && m.ack >= 1 ? 4000 : 1500);
  }

  directBtn.addEventListener("click", async () => {
    const to = number();
    const input = $("[name=wa_phone]");
    if (!to || !to.startsWith("91") || to.length !== 12) {
      setFieldError(el, "wa_phone", "Enter the customer's 10-digit WhatsApp number"); input.focus(); return;
    }
    clearErrors(el);
    directBtn.disabled = true;
    try {
      const r = await api.post("/api/followups/send-doc", { kind, id, phone: to, body: $("[name=wa_text]").value.trim() });
      sentId = r.id; shownPhone = r.phone;
      directBtn.hidden = true;
      drawSent({ status: "queued", ack: 0 });
      toast(`${Kind} is going to ${who} on WhatsApp`, "ok");
      follow();
    } catch (err) {
      directBtn.disabled = false;
      if (err.field) setFieldError(el, err.field, err.message);
      else {
        errToast(err);
        if (err.status === 409) { direct.hidden = true; showWays(true); }   // WhatsApp dropped: the other ways
      }
    }
  });

  prepare();
  checkDirect();
  return m;
}

export function describeItem(it) {
  const parts = [];
  if (it.variant_name) parts.push(it.variant_name);
  Object.entries(it.specs || {}).forEach(([k, v]) => parts.push(`${k}: ${v}`));
  if (it.pricing_basis === "sqft") parts.push(`${num(it.length)}′ × ${num(it.width)}′`);
  if (it.pricing_basis === "cft") parts.push(`${num(it.length)}′ × ${num(it.width)}″ × ${num(it.thickness)}″`);
  if (it.pricing_basis === "rft") parts.push(`${num(it.length)}′ long`);
  return parts.join(" · ");
}
export function qtyText(it) {
  const label = { sqft: "sq.ft", cft: "cu.ft", rft: "r.ft" }[it.pricing_basis];
  return `${num(it.qty)} ${esc(it.unit)}${label ? ` = ${num(it.measure)} ${label}` : ""}`;
}
export function rateUnit(it) { return { sqft: "/sq.ft", cft: "/cu.ft", rft: "/r.ft" }[it.pricing_basis] || "/" + it.unit; }

// ---------------------------------------------------------------- charts (single series, validated colour --chart)
export function barChart(data, { valueKey = "value", labelKey = "label", fmt = (v) => v, height = 220 } = {}) {
  if (!data.length) return emptyHTML("chart", "No data yet", "Numbers will appear here once there is activity.");
  // drawn at the phone's own width, so labels stay readable instead of being shrunk to a few pixels
  const narrow = window.innerWidth <= 640;
  const W = narrow ? Math.max(280, Math.min(640, window.innerWidth - 56)) : 640, H = narrow ? Math.min(height, 200) : height;
  const padL = narrow ? 40 : 52, padB = 26, padT = 12, padR = 8;
  const max = Math.max(...data.map((d) => d[valueKey]), 1);
  const nice = Math.pow(10, Math.floor(Math.log10(max)));
  let top = Math.ceil(max / nice) * nice;
  // whole-number data (counts): keep the axis steps whole too (no "3.75 customers")
  if (data.every((d) => Number.isInteger(d[valueKey])) && !Number.isInteger(top / 4)) top = Math.max(4, Math.ceil(max / 4) * 4);
  const bw = (W - padL - padR) / data.length;
  const barW = Math.max(3, Math.min(34, bw - 2));
  const y = (v) => padT + (H - padT - padB) * (1 - v / top);
  let grid = "";
  for (let i = 0; i <= 4; i++) {
    const v = (top / 4) * i;
    grid += `<line class="grid-line" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/><text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end">${esc(shortNum(v))}</text>`;
  }
  const every = Math.ceil(data.length / (narrow ? 6 : 10));
  const bars = data.map((d, i) => {
    const x = padL + i * bw + (bw - barW) / 2;
    const v = d[valueKey];
    const h = Math.max(0, H - padB - y(v));
    const r = Math.min(4, barW / 2, h);
    const path = h > 0 ? `M${x},${H - padB} V${y(v) + r} Q${x},${y(v)} ${x + r},${y(v)} H${x + barW - r} Q${x + barW},${y(v)} ${x + barW},${y(v) + r} V${H - padB} Z` : "";
    const lbl = i % every === 0 ? `<text x="${x + barW / 2}" y="${H - 8}" text-anchor="middle">${esc(d.short || d[labelKey])}</text>` : "";
    return `<g><rect x="${padL + i * bw}" y="${padT}" width="${bw}" height="${H - padT - padB}" fill="transparent" data-tip="${esc(d[labelKey])}: ${esc(fmt(v))}"/>${path ? `<path class="bar" d="${path}" pointer-events="none"/>` : ""}${lbl}</g>`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" ${narrow ? `style="height:auto;aspect-ratio:${W}/${H}"` : ""} role="img" aria-label="Bar chart">${grid}${bars}</svg>`;
}
function shortNum(v) {
  if (v >= 1e7) return (v / 1e7).toFixed(1).replace(/\.0$/, "") + "Cr";
  if (v >= 1e5) return (v / 1e5).toFixed(1).replace(/\.0$/, "") + "L";
  if (v >= 1e3) return (v / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return String(Math.round(v * 100) / 100);
}
export function bindChartTips(root) {
  let tip = document.querySelector(".chart-tip");
  root.querySelectorAll("[data-tip]").forEach((el) => {
    el.addEventListener("pointerenter", (e) => {
      if (!tip) { tip = document.createElement("div"); tip.className = "chart-tip"; document.body.appendChild(tip); }
      tip.textContent = el.dataset.tip; tip.hidden = false;
      el.nextElementSibling?.classList?.add("hl");
    });
    el.addEventListener("pointermove", (e) => { if (tip) { tip.style.left = e.clientX + 12 + "px"; tip.style.top = e.clientY - 36 + "px"; } });
    el.addEventListener("pointerleave", () => { if (tip) tip.hidden = true; el.nextElementSibling?.classList?.remove("hl"); });
  });
}
