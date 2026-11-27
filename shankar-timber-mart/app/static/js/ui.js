// Shared UI helpers: escaping, formatting, toasts, modals, form fields, states.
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
  const W = 640, H = height, padL = 52, padB = 26, padT = 12, padR = 8;
  const max = Math.max(...data.map((d) => d[valueKey]), 1);
  const nice = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / nice) * nice;
  const bw = (W - padL - padR) / data.length;
  const barW = Math.max(3, Math.min(34, bw - 2));
  const y = (v) => padT + (H - padT - padB) * (1 - v / top);
  let grid = "";
  for (let i = 0; i <= 4; i++) {
    const v = (top / 4) * i;
    grid += `<line class="grid-line" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/><text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end">${esc(shortNum(v))}</text>`;
  }
  const every = Math.ceil(data.length / 10);
  const bars = data.map((d, i) => {
    const x = padL + i * bw + (bw - barW) / 2;
    const v = d[valueKey];
    const h = Math.max(0, H - padB - y(v));
    const r = Math.min(4, barW / 2, h);
    const path = h > 0 ? `M${x},${H - padB} V${y(v) + r} Q${x},${y(v)} ${x + r},${y(v)} H${x + barW - r} Q${x + barW},${y(v)} ${x + barW},${y(v) + r} V${H - padB} Z` : "";
    const lbl = i % every === 0 ? `<text x="${x + barW / 2}" y="${H - 8}" text-anchor="middle">${esc(d.short || d[labelKey])}</text>` : "";
    return `<g><rect x="${padL + i * bw}" y="${padT}" width="${bw}" height="${H - padT - padB}" fill="transparent" data-tip="${esc(d[labelKey])}: ${esc(fmt(v))}"/>${path ? `<path class="bar" d="${path}" pointer-events="none"/>` : ""}${lbl}</g>`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart">${grid}${bars}</svg>`;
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
