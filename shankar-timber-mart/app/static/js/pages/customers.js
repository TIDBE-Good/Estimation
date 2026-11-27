import { api, qs } from "../api.js";
import { icon } from "../icons.js";
import { L, t } from "../i18n.js";
import { openVoiceCustomer } from "../voicecustomer.js";
import { bindRequirementPicker, requirementHTML, requirementItems } from "../reqpicker.js";
import { badge, busy, can, clearErrors, confirmDialog, debounce, describeItem, digitAttrs, emptyHTML, errorHTML, esc, fdate, fdatetime, field, formData, initials, inr, inr0, isAdmin, loadingHTML, modal, num, pager, scrollMode, setFieldError, showError, store, toast, whatsappLink } from "../ui.js";

export async function render(ctx) {
  if (ctx.mode === "form") return renderForm(ctx);
  if (ctx.mode === "view") return renderView(ctx);
  return renderList(ctx);
}

// ---------------------------------------------------------------- list
async function renderList(ctx) {
  const { root, query } = ctx;
  ctx.setActions(`<button class="btn" data-voice-new title="Add a new customer by voice">${icon("mic")} <span class="desktop-only">New by voice</span></button><a class="btn btn-primary" href="#/customers/new">${icon("userPlus")} <span class="desktop-only">New Customer</span></a>`);
  document.querySelector("[data-voice-new]")?.addEventListener("click", () => openVoiceCustomer({ onSaved: (c) => { location.hash = `#/customers/${c.id}`; } }));
  root.innerHTML = `
    <div class="searchbox">${icon("search")}<input class="input" type="search" name="q" value="${esc(query.q || "")}" placeholder="Search by name, phone, customer ID, GSTIN…" aria-label="Search customers"></div>
    <div data-list style="margin-top:14px">${loadingHTML()}</div>`;
  const input = root.querySelector("[name=q]");
  let page = 1;
  const load = async () => {
    const box = root.querySelector("[data-list]");
    try {
      const d = await api.get("/api/customers" + qs({ q: input.value.trim(), page }));
      if (!d.items.length) {
        box.innerHTML = input.value.trim()
          ? emptyHTML("search", "No customer found", `Nobody matches “${esc(input.value)}”.`, `<a class="btn btn-primary" href="#/customers/new">${icon("userPlus")} Add new customer</a>`)
          : emptyHTML("users", "No customers yet", "Add your first customer to start making estimates.", `<a class="btn btn-primary btn-lg" href="#/customers/new">${icon("userPlus")} Add customer</a>`);
        return;
      }
      box.innerHTML = `<div class="list">${d.items.map((c) => `
        <a class="row-card" href="#/customers/${c.id}"><div class="avatar">${esc(initials(c.name))}</div>
          <div class="grow"><div class="t1">${esc(c.name)}</div><div class="t2">${esc(c.code)} · ${icon("phone")} ${esc(c.phone)}${c.city ? " · " + esc(c.city) : ""}${c.gstin ? " · GST" : ""}</div></div>
          <div class="amt">${c.balance > 0 ? `<span style="color:var(--danger)">${inr0(c.balance)}</span><div class="tiny muted">due</div>` : c.billed > 0 ? `${inr0(c.billed)}<div class="tiny muted">billed</div>` : ""}</div>
          ${icon("right")}</a>`).join("")}</div>`;
      box.appendChild(pager(d.total, d.page, d.size, (p) => { page = p; load(); }));
    } catch (e) { box.innerHTML = errorHTML(e); }
  };
  input.addEventListener("input", debounce(() => { page = 1; load(); }, 300));
  load();
}

// ---------------------------------------------------------------- form (3 pages: name & mobile → address → requirement)
const PAGES = [
  { title: "Name & mobile", ta: "பெயர் & கைபேசி" },
  { title: "Address", ta: "முகவரி" },
  { title: "Requirement", ta: "தேவை" },
];
const ESTIMATE_PAGE = { title: "Estimate", ta: "மதிப்பீடு" }; // 4th page, only in the New Estimate portal
const MORE = ["whatsapp", "email", "delivery_address", "state", "gstin", "notes"];
const pageOfField = (name) => (["name", "phone"].includes(name) ? 0 : name.startsWith("req_") ? 2 : 1);

/** estimate: adds a 4th page (the product estimate) for the New Estimate portal. */
export function customerFormHTML(c = {}, { edit = false, cancel = false, estimate = false } = {}) {
  const states = store.meta.states.map((s) => [s.name, `${s.name} (${s.code})`]);
  const moreFilled = MORE.some((k) => c[k] && !(k === "state" && c[k] === "Tamil Nadu"));
  const pages = estimate ? [...PAGES, ESTIMATE_PAGE] : PAGES;
  return `<div class="cust-steps ${estimate ? "four" : ""}" data-steps data-edit="${edit ? 1 : 0}">
    <ol class="stepper" aria-label="Steps">${pages.map((p, k) => `
      <li><button type="button" class="step" data-goto="${k}" ${k === 0 ? 'aria-current="step"' : ""}>
        <span class="step-num">${k + 1}</span><span class="step-t">${esc(p.title)}<small class="ta" lang="ta">${esc(p.ta)}</small></span></button></li>`).join("")}
    </ol>

    <section data-page="0">
      <div class="form-grid">
        ${field({ name: "name", label: "Customer / company name", labelTa: "பெயர்", value: c.name, required: true, attrs: 'autocomplete="off"' })}
        ${field({ name: "phone", label: "Mobile number", labelTa: "கைபேசி", value: c.phone, required: true, type: "tel", placeholder: "10 digits", attrs: digitAttrs("phone") })}
      </div>
    </section>

    <section data-page="1" hidden>
      <div class="form-grid">
        ${field({ name: "address", label: "Billing address", labelTa: "முகவரி", value: c.address, type: "textarea", full: true })}
        ${field({ name: "city", label: "City / Town", labelTa: "ஊர்", value: c.city })}
        ${field({ name: "pincode", label: "Pincode", labelTa: "பின்கோடு", value: c.pincode, placeholder: "6 digits", attrs: digitAttrs("6") })}
      </div>
      <details class="more-details" data-more ${moreFilled ? "open" : ""}>
        <summary>${icon("plus")} More details <small class="muted">(optional) WhatsApp, email, delivery address, state, GSTIN, notes</small></summary>
        <div class="form-grid" style="margin-top:12px">
          <div class="field" data-field="whatsapp"><label>WhatsApp number <small class="ta" lang="ta">வாட்ஸ்அப்</small></label>
            <input class="input" name="whatsapp" type="tel" ${digitAttrs("phone")} value="${esc(c.whatsapp)}" placeholder="Optional">
            <label class="check small"><input type="checkbox" data-same ${c.whatsapp && c.whatsapp === c.phone ? "checked" : ""}> Same as mobile</label><div class="field-error" hidden></div></div>
          ${field({ name: "email", label: "Email", value: c.email, type: "email", placeholder: "Optional" })}
          ${field({ name: "delivery_address", label: "Delivery / site address", labelTa: "டெலிவரி முகவரி", value: c.delivery_address, type: "textarea", full: true, placeholder: "Leave empty if same as billing" })}
          ${field({ name: "state", label: "State", labelTa: "மாநிலம்", type: "select", value: c.state || "Tamil Nadu", options: states, hint: "Tamil Nadu → CGST + SGST. Other states → IGST." })}
          ${field({ name: "gstin", label: "GSTIN (if business)", value: c.gstin, placeholder: "15 characters, optional", attrs: 'style="text-transform:uppercase"' })}
          ${field({ name: "notes", label: "Notes", value: c.notes, type: "textarea", full: true })}
        </div>
      </details>
    </section>

    <section data-page="2" hidden>
      <p class="muted" style="margin:0 0 4px">What is the customer looking for? <small class="ta" lang="ta">வாடிக்கையாளருக்கு என்ன வேண்டும்?</small> <small>(optional)</small></p>
      ${requirementHTML(c)}
    </section>
${estimate ? `
    <section data-page="3" hidden>
      <div data-estimate-page></div>
    </section>` : ""}

    <div class="step-nav">
      ${cancel ? `<button type="button" class="btn btn-lg" data-cancel>${icon("x")} Cancel</button>` : ""}
      <button type="button" class="btn btn-lg" data-prev hidden>${icon("left")} Back</button>
      <span class="grow"></span>
      ${edit ? `<button type="button" class="btn btn-lg" data-save-any>${icon("check")} Save changes</button>` : ""}
      <button type="button" class="btn btn-primary btn-lg" data-next>Next ${icon("right")}</button>
      ${estimate ? `<button type="button" class="btn btn-lg" data-save-only hidden>${icon("userPlus")} Save customer only</button>` : ""}
      <button type="button" class="btn btn-primary btn-lg" data-save hidden>${icon("check")} ${edit ? "Save changes" : estimate ? "Save customer &amp; estimate" : "Save customer"}</button>
    </div>
  </div>`;
}

const normPhone = (v) => {
  let d = String(v || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
};

/**
 * Wires the 3-page customer form.
 * onSave() saves (called on the last page, or any page when editing); onCancel() leaves;
 * onUseExisting(customer) is offered when the mobile number already belongs to someone.
 * Portal extras: onSaveOnly() for "Save customer only", onPage(n) after a page is shown,
 * skipLookup(phone) → true when that number is the existing customer already being used.
 */
export function bindCustomerForm(el, { onSave, onCancel, onUseExisting, onSaveOnly, onPage, skipLookup } = {}) {
  const ph = el.querySelector("[name=phone]"), wa = el.querySelector("[name=whatsapp]"), same = el.querySelector("[data-same]");
  same.addEventListener("change", () => { if (same.checked) wa.value = ph.value; });
  ph.addEventListener("input", () => { if (same.checked) wa.value = ph.value; });
  const gst = el.querySelector("[name=gstin]"), st = el.querySelector("[name=state]");
  gst.addEventListener("input", () => {
    const code = gst.value.trim().slice(0, 2);
    const s = store.meta.states.find((x) => x.code === code);
    if (gst.value.trim().length >= 2 && s) st.value = s.name;
  });
  bindRequirementPicker(el);

  const steps = el.querySelector("[data-steps]");
  const edit = steps.dataset.edit === "1";
  const last = steps.querySelectorAll("[data-page]").length - 1;
  let page = 0, checking = false;

  function show(n, { scroll = true } = {}) {
    page = n;
    steps.querySelectorAll("[data-page]").forEach((s) => { s.hidden = Number(s.dataset.page) !== n; });
    steps.querySelectorAll("[data-goto]").forEach((b) => {
      const k = Number(b.dataset.goto);
      if (k === n) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      b.classList.toggle("done", k < n);
    });
    steps.querySelector("[data-prev]").hidden = n === 0;
    const cancel = steps.querySelector("[data-cancel]"); if (cancel) cancel.hidden = n !== 0;
    steps.querySelector("[data-next]").hidden = n === last;
    steps.querySelector("[data-save]").hidden = n !== last;
    const saveOnly = steps.querySelector("[data-save-only]"); if (saveOnly) saveOnly.hidden = n !== last;
    const scroller = el.closest(".modal-body");
    if (scroller) scroller.scrollTop = 0; else if (scroll) steps.scrollIntoView({ block: "start", behavior: scrollMode() });
    const first = steps.querySelector(`[data-page="${n}"] .input`);
    if (scroll && first && n < last && window.innerWidth > 640) setTimeout(() => first.focus({ preventScroll: true }), 50);
    if (onPage) onPage(n);
  }

  /** Checks page 1 before leaving it (and warns early about a mobile number that is already used). */
  async function pageOneOk() {
    clearErrors(el);
    const name = el.querySelector("[name=name]").value.trim();
    if (name.length < 2) { setFieldError(el, "name", name ? "The name is too short" : "Please enter the customer name"); return false; }
    const phone = normPhone(ph.value);
    if (!phone) { setFieldError(el, "phone", "Enter a 10-digit mobile number"); return false; }
    if (!edit && !(skipLookup && skipLookup(phone))) {
      try {
        const { customer } = await api.get("/api/customers/lookup" + qs({ phone }));
        if (customer) {
          setFieldError(el, "phone", `This mobile number already belongs to ${customer.name} (${customer.code})`);
          if (onUseExisting) {
            const ok = await confirmDialog({ title: "Customer already exists", message: `<b>${esc(customer.name)}</b> (${esc(customer.code)}) already has this mobile number. Use this customer?`, ok: "Use this customer" });
            if (ok) onUseExisting(customer);
          }
          return false;
        }
      } catch { /* the server checks again when saving */ }
    }
    return true;
  }
  async function pageTwoOk() {
    clearErrors(el);
    const pin = el.querySelector("[name=pincode]").value.trim();
    if (pin && !/^\d{6}$/.test(pin)) { setFieldError(el, "pincode", "Pincode must be 6 digits"); return false; }
    return true;
  }
  async function next() {
    if (checking) return;
    checking = true;
    try {
      if (page === 0 && !(await pageOneOk())) return;
      if (page === 1 && !(await pageTwoOk())) return;
      show(Math.min(last, page + 1));
    } finally { checking = false; }
  }
  async function goTo(n) {
    if (n <= page) return show(n);
    while (page < n) { const before = page; await next(); if (page === before) return; } // only forward through valid pages
  }

  steps.querySelector("[data-next]").addEventListener("click", next);
  steps.querySelector("[data-prev]").addEventListener("click", () => show(Math.max(0, page - 1)));
  steps.querySelector("[data-cancel]")?.addEventListener("click", () => onCancel && onCancel());
  steps.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => goTo(Number(b.dataset.goto))));
  const save = async (btn) => { if (page === 0 && !(await pageOneOk())) return; if (onSave) busy(btn, onSave); };
  steps.querySelector("[data-save]").addEventListener("click", (e) => save(e.currentTarget));
  steps.querySelector("[data-save-any]")?.addEventListener("click", (e) => save(e.currentTarget));
  steps.querySelector("[data-save-only]")?.addEventListener("click", (e) => { if (onSaveOnly) busy(e.currentTarget, onSaveOnly); });
  // Enter moves to the next page (or saves on the last one); never submits the half-filled form
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || !e.target.matches("input.input[name], select.input[name]")) return;
    e.preventDefault();
    if (page < last) next(); else steps.querySelector("[data-save]").click();
  });
  el.addEventListener("submit", (e) => e.preventDefault());

  /** Shows the page holding a field (used when the server rejects a value). */
  el._showField = (name) => {
    const n = pageOfField(name);
    show(n);
    if (MORE.includes(name)) el.querySelector("[data-more]").open = true;
  };
  el._showPage = (n) => show(Math.max(0, Math.min(last, n)));
  show(0, { scroll: false });
}

/** Saves the form; on duplicate phone offers the existing customer. Returns customer or null. */
export async function saveCustomer(el, id, { onUseExisting } = {}) {
  clearErrors(el);
  const d = formData(el);
  try {
    const r = id ? await api.put(`/api/customers/${id}`, d) : await api.post("/api/customers", d);
    toast(id ? "Customer updated" : r.same_name_count
      ? `Customer saved with new ID ${r.customer.code} · ${r.same_name_count} other customer${r.same_name_count > 1 ? "s have" : " has"} the same name`
      : `Customer saved · ${r.customer.code}`, "ok");
    return r.customer;
  } catch (e) {
    if (e.field && el._showField) el._showField(e.field);
    showError(el, e);
    if (e.code === "duplicate_customer" && e.field === "phone" && onUseExisting) {
      try {
        const { customer } = await api.get("/api/customers/lookup" + qs({ phone: d.phone }));
        if (customer) {
          const ok = await confirmDialog({ title: "Customer already exists", message: `<b>${esc(customer.name)}</b> (${esc(customer.code)}) already has this phone number. Use this customer?`, ok: "Use this customer" });
          if (ok) onUseExisting(customer);
        }
      } catch {}
    }
    return null;
  }
}

export function openCustomerModal({ initial = {}, onSaved, onClose }) {
  let handedOff = false;
  const m = modal({
    onClose: () => { if (!handedOff) onClose && onClose(); },
    title: `${icon("userPlus")} New Customer`, size: "wide",
    body: `<form novalidate>${customerFormHTML(initial)}</form>`,
    foot: `<button class="btn" data-voice style="margin-right:auto">${icon("mic")} Fill by voice</button><button class="btn" data-close>${icon("x")} Cancel</button>`,
  });
  const form = m.el.querySelector("form");
  m.el.querySelector("[data-voice]").addEventListener("click", () => {
    const typed = Object.fromEntries(Object.entries(formData(form)).filter(([k, v]) => v && !(k === "state" && v === "Tamil Nadu")));
    handedOff = true; m.close();
    openVoiceCustomer({ initial: { ...initial, ...typed }, onSaved, onClose });
  });
  const useExisting = (c) => { m.close(); onSaved(c); };
  bindCustomerForm(form, {
    onUseExisting: useExisting,
    onSave: async () => {
      const c = await saveCustomer(form, null, { onUseExisting: useExisting });
      if (c) { m.close(); onSaved(c); }
    },
  });
  return m;
}

async function renderForm(ctx) {
  const { root, params } = ctx;
  let c = {};
  if (params.id) {
    c = (await api.get(`/api/customers/${params.id}`)).customer;
    if (!c.can_edit) { root.innerHTML = `<div class="error-box">${icon("lock")} You do not have permission to edit customers.</div>`; return; }
    ctx.setTitle(`Edit ${c.name}`);
  } else ctx.setTitle("New Customer");
  root.innerHTML = `${params.id ? "" : `<div class="info-box" style="margin-bottom:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">${icon("mic")}<span style="flex:1">Prefer to speak? I will ask each detail one by one.</span><button class="btn btn-primary" type="button" data-voice>${icon("mic")} Fill by voice</button></div>`}<form class="card" novalidate>${customerFormHTML(c, { edit: !!params.id, cancel: true })}</form>`;
  const form = root.querySelector("form");
  let dirty = false;
  const leaveTo = (hash) => { dirty = false; location.hash = hash; };
  root.querySelector("[data-voice]")?.addEventListener("click", () => {
    const typed = Object.fromEntries(Object.entries(formData(form)).filter(([k, v]) => v && !(k === "state" && v === "Tamil Nadu")));
    openVoiceCustomer({ initial: typed, onSaved: (saved) => leaveTo(`#/customers/${saved.id}`) });
  });
  form.addEventListener("input", () => (dirty = true));
  form.addEventListener("req-change", () => { dirty = true; }); // products added / removed / size or colour changed
  ctx.onLeave(async () => !dirty || !!(await confirmDialog({ title: "Leave without saving?", message: "Your changes will be lost.", ok: "Leave", danger: true })));
  bindCustomerForm(form, {
    onCancel: () => { location.hash = params.id ? `#/customers/${params.id}` : "#/customers"; },
    onUseExisting: (x) => leaveTo(`#/customers/${x.id}`),
    onSave: async () => {
      const saved = await saveCustomer(form, params.id, { onUseExisting: (x) => leaveTo(`#/customers/${x.id}`) });
      if (saved) leaveTo(`#/customers/${saved.id}`);
    },
  });
}

// ---------------------------------------------------------------- view
async function renderView(ctx) {
  const { root, params } = ctx;
  const c = (await api.get(`/api/customers/${params.id}`)).customer;
  ctx.setTitle(c.name);
  const s = c.summary;
  ctx.setActions(`<a class="btn btn-primary" href="#/estimates/new?customer=${c.id}">${icon("plus")} <span class="desktop-only">New Estimate</span></a>`);
  const wa = c.whatsapp || c.phone;
  root.innerHTML = `
    ${c.is_deleted ? `<div class="banner warn">${icon("trash")}<span>This customer is deleted (in the recycle bin).</span></div>` : ""}
    <div class="card">
      <div style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap">
        <div class="avatar" style="width:64px;height:64px;font-size:1.4rem">${esc(initials(c.name))}</div>
        <div style="flex:1;min-width:220px">
          <h2>${esc(c.name)}</h2>
          <div class="muted">${esc(c.code)} · since ${fdate(c.created_at)}${c.created_by_name ? " · added by " + esc(c.created_by_name) : ""}</div>
          <dl class="kv" style="margin-top:12px">
            <dt>${icon("phone")} Phone</dt><dd><a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></dd>
            ${c.whatsapp ? `<dt>${icon("chat")} WhatsApp</dt><dd>${esc(c.whatsapp)}</dd>` : ""}
            ${c.email ? `<dt>Email</dt><dd>${esc(c.email)}</dd>` : ""}
            ${c.address ? `<dt>${icon("pin")} Address</dt><dd>${esc(c.address)}${c.city ? ", " + esc(c.city) : ""}${c.pincode ? " - " + esc(c.pincode) : ""}</dd>` : ""}
            ${c.delivery_address ? `<dt>${icon("truck")} Delivery</dt><dd>${esc(c.delivery_address)}</dd>` : ""}
            <dt>State</dt><dd>${esc(c.state)} (${esc(c.state_code)})</dd>
            ${c.gstin ? `<dt>GSTIN</dt><dd>${esc(c.gstin)}</dd>` : ""}
            ${c.notes ? `<dt>Notes</dt><dd>${esc(c.notes)}</dd>` : ""}
            ${requirementItems(c).length ? `<dt>${icon("package")} Asked for</dt><dd><ol class="req-view-list">${requirementItems(c).map((x) =>
              `<li><b>${esc(x.req_product || x.req_product_type)}</b>${[["req_product_type", "Type"], ["req_size", "Size"], ["req_colour", "Colour"]]
                .filter(([k]) => x[k] && !(k === "req_product_type" && !x.req_product)).map(([k, l]) => ` · <span class="small muted">${l}:</span> ${esc(x[k])}`).join("")}</li>`).join("")}</ol></dd>` : ""}
          </dl>
        </div>
      </div>
      <div class="btn-row" style="margin-top:16px">
        <a class="btn btn-primary" href="#/estimates/new?customer=${c.id}">${icon("plus")} ${L("newEstimate")}</a>
        <a class="btn" href="tel:${esc(c.phone)}">${icon("phone")} Call</a>
        <a class="btn" target="_blank" rel="noopener" href="${whatsappLink(wa, `Hello ${c.name}, greetings from ${store.meta.settings.company_name}.`)}">${icon("chat")} WhatsApp</a>
        ${c.can_edit && !c.is_deleted ? `<a class="btn" href="#/customers/${c.id}/edit">${icon("edit")} ${L("edit")}</a>` : ""}
        ${c.can_delete && !c.is_deleted ? `<button class="btn btn-danger" data-del>${icon("trash")} ${L("delete")}</button>` : ""}
        ${isAdmin() && c.is_deleted ? `<button class="btn" data-restore>${icon("undo")} Restore</button>` : ""}
      </div>
    </div>
    <div class="grid g4 keep2" style="margin-top:16px">
      <div class="card stat"><div class="label">Total billed</div><div class="value">${inr0(s.billed)}</div><div class="sub">${s.invoices} bills</div></div>
      <div class="card stat"><div class="label">Paid</div><div class="value">${inr0(s.paid)}</div><div class="sub">${s.advance_unbilled ? "+ " + inr0(s.advance_unbilled) + " advance" : "&nbsp;"}</div></div>
      <div class="card stat"><div class="label">Balance due</div><div class="value" style="color:${s.balance > 0 ? "var(--danger)" : "inherit"}">${inr0(s.balance)}</div><div class="sub">${s.last_purchase ? "Last purchase " + fdate(s.last_purchase) : "No purchases yet"}</div></div>
      <div class="card stat"><div class="label">Estimates</div><div class="value">${s.estimates}</div><div class="sub">&nbsp;</div></div>
    </div>
    <div class="pill-tabs" style="margin-top:18px" role="tablist">
      <button class="chip on" data-tab="inv">${icon("receipt")} Bills (${c.invoices.length})</button>
      <button class="chip" data-tab="est">${icon("file")} Estimates (${c.estimates.length})</button>
      <button class="chip" data-tab="prod">${icon("package")} Products bought (${c.products.length})</button>
      <button class="chip" data-tab="pay">${icon("wallet")} Payments (${c.payments.length})</button>
    </div>
    <div data-tabbox></div>`;
  const tabs = {
    inv: () => c.invoices.length ? `<div class="list">${c.invoices.map((i) => `<a class="row-card" href="#/invoices/${i.id}"><div class="grow"><div class="t1">${esc(i.number)}</div><div class="t2">${fdatetime(i.invoice_date + " " + i.invoice_time)} · GST ${inr(i.total_tax)}</div></div><div class="amt">${inr0(i.grand_total)}<div class="tiny">${i.balance > 0 ? `<span style="color:var(--danger)">due ${inr0(i.balance)}</span>` : ""}</div><div>${badge(i.status)}</div></div></a>`).join("")}</div>` : emptyHTML("receipt", "No bills yet"),
    est: () => c.estimates.length ? `<div class="list">${c.estimates.map((x) => `<a class="row-card" href="#/estimates/${x.id}"><div class="grow"><div class="t1">${esc(x.number)}</div><div class="t2">${fdate(x.estimate_date)}</div></div><div class="amt">${inr0(x.grand_total)}<div>${badge(x.status)}</div></div></a>`).join("")}</div>` : emptyHTML("file", "No estimates yet", "", `<a class="btn btn-primary" href="#/estimates/new?customer=${c.id}">${icon("plus")} New Estimate</a>`),
    prod: () => c.products.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Date & time</th><th>Bill</th><th>Product & specification</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">GST</th><th class="num">Amount</th></tr></thead><tbody>
      ${c.products.map((p) => { const it = { ...p, specs: JSON.parse(p.specs_json || "{}") }; return `<tr class="click" data-go="#/invoices/${p.invoice_id}"><td class="nowrap">${fdatetime(p.invoice_date + " " + p.invoice_time)}</td><td class="nowrap">${esc(p.invoice_number)}</td><td><b>${esc(p.name)}</b><div class="small muted">${esc(describeItem(it))}</div></td><td class="num">${num(p.qty)} ${esc(p.unit)}</td><td class="num">${inr(p.rate)}</td><td class="num">${num(p.gst_rate)}%</td><td class="num">${inr(p.total)}</td></tr>`; }).join("")}</tbody></table></div>` : emptyHTML("package", "No products bought yet"),
    pay: () => c.payments.length ? `<div class="list">${c.payments.map((p) => `<div class="row-card" data-go="/api/pdf/receipt/${p.id}" data-pdf><div class="grow"><div class="t1">${esc(p.receipt_no)} ${p.is_void ? badge("void") : ""}</div><div class="t2">${fdatetime(p.paid_at)} · ${esc(p.method)}${p.reference ? " · " + esc(p.reference) : ""} · ${esc(p.invoice_number || p.estimate_number || "")}</div></div><div class="amt">${inr(p.amount)}</div>${icon("download")}</div>`).join("")}</div>` : emptyHTML("wallet", "No payments yet"),
  };
  const box = root.querySelector("[data-tabbox]");
  const show = (k) => {
    root.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === k));
    box.innerHTML = tabs[k]();
    box.querySelectorAll("[data-go]").forEach((el) => el.addEventListener("click", () => { if (el.dataset.pdf !== undefined) window.open(el.dataset.go, "_blank"); else location.hash = el.dataset.go; }));
  };
  root.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => show(b.dataset.tab)));
  show("inv");
  root.querySelector("[data-del]")?.addEventListener("click", async () => {
    const ok = await confirmDialog({ title: "Delete customer?", message: `<b>${esc(c.name)}</b> will move to the recycle bin. Their bills stay safe and the admin can restore them.`, ok: "Delete", danger: true });
    if (!ok) return;
    try { await api.del(`/api/customers/${c.id}`); toast("Customer deleted", "ok"); location.hash = "#/customers"; } catch (e) { showError(root, e); }
  });
  root.querySelector("[data-restore]")?.addEventListener("click", async () => {
    try { await api.post(`/api/customers/${c.id}/restore`); toast("Customer restored", "ok"); renderView(ctx); } catch (e) { showError(root, e); }
  });
}
