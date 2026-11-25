import { api, qs } from "../api.js";
import { icon } from "../icons.js";
import { L } from "../i18n.js";
import { openVoiceCustomer } from "../voicecustomer.js";
import { badge, busy, can, clearErrors, confirmDialog, debounce, describeItem, emptyHTML, errorHTML, esc, fdate, fdatetime, field, formData, initials, inr, inr0, isAdmin, loadingHTML, modal, num, pager, showError, store, toast, whatsappLink } from "../ui.js";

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

// ---------------------------------------------------------------- form
export function customerFormHTML(c = {}) {
  const states = store.meta.states.map((s) => [s.name, `${s.name} (${s.code})`]);
  return `<div class="form-grid">
    ${field({ name: "name", label: "Customer / company name", labelTa: "பெயர்", value: c.name, required: true, attrs: 'autocomplete="off"' })}
    ${field({ name: "phone", label: "Mobile number", labelTa: "கைபேசி", value: c.phone, required: true, type: "tel", inputmode: "numeric", placeholder: "10 digits", attrs: 'autocomplete="off"' })}
    <div class="field" data-field="whatsapp"><label>WhatsApp number <small class="ta" lang="ta">வாட்ஸ்அப்</small></label>
      <input class="input" name="whatsapp" type="tel" inputmode="numeric" value="${esc(c.whatsapp)}" placeholder="Optional">
      <label class="check small"><input type="checkbox" data-same ${c.whatsapp && c.whatsapp === c.phone ? "checked" : ""}> Same as mobile</label><div class="field-error" hidden></div></div>
    ${field({ name: "email", label: "Email", value: c.email, type: "email", placeholder: "Optional" })}
    ${field({ name: "address", label: "Billing address", labelTa: "முகவரி", value: c.address, type: "textarea", full: true })}
    ${field({ name: "delivery_address", label: "Delivery / site address", labelTa: "டெலிவரி முகவரி", value: c.delivery_address, type: "textarea", full: true, placeholder: "Leave empty if same as billing" })}
    ${field({ name: "city", label: "City / Town", labelTa: "ஊர்", value: c.city })}
    ${field({ name: "pincode", label: "Pincode", value: c.pincode, inputmode: "numeric" })}
    ${field({ name: "state", label: "State", labelTa: "மாநிலம்", type: "select", value: c.state || "Tamil Nadu", options: states, hint: "Tamil Nadu → CGST + SGST. Other states → IGST." })}
    ${field({ name: "gstin", label: "GSTIN (if business)", value: c.gstin, placeholder: "15 characters, optional", attrs: 'style="text-transform:uppercase"' })}
    ${field({ name: "notes", label: "Notes", value: c.notes, type: "textarea", full: true })}
  </div>`;
}

export function bindCustomerForm(el) {
  const ph = el.querySelector("[name=phone]"), wa = el.querySelector("[name=whatsapp]"), same = el.querySelector("[data-same]");
  same.addEventListener("change", () => { if (same.checked) wa.value = ph.value; });
  ph.addEventListener("input", () => { if (same.checked) wa.value = ph.value; });
  const gst = el.querySelector("[name=gstin]"), st = el.querySelector("[name=state]");
  gst.addEventListener("input", () => {
    const code = gst.value.trim().slice(0, 2);
    const s = store.meta.states.find((x) => x.code === code);
    if (gst.value.trim().length >= 2 && s) st.value = s.name;
  });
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
    foot: `<button class="btn" data-voice style="margin-right:auto">${icon("mic")} Fill by voice</button><button class="btn" data-close>${icon("x")} Cancel</button><button class="btn btn-primary btn-lg" data-save>${icon("check")} Save customer</button>`,
  });
  const form = m.el.querySelector("form");
  m.el.querySelector("[data-voice]").addEventListener("click", () => {
    const typed = Object.fromEntries(Object.entries(formData(form)).filter(([k, v]) => v && !(k === "state" && v === "Tamil Nadu")));
    handedOff = true; m.close();
    openVoiceCustomer({ initial: { ...initial, ...typed }, onSaved, onClose });
  });
  bindCustomerForm(form);
  form.addEventListener("submit", (e) => e.preventDefault());
  m.el.querySelector("[data-save]").addEventListener("click", (e) => busy(e.currentTarget, async () => {
    const c = await saveCustomer(form, null, { onUseExisting: (c) => { m.close(); onSaved(c); } });
    if (c) { m.close(); onSaved(c); }
  }));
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
  root.innerHTML = `${params.id ? "" : `<div class="info-box" style="margin-bottom:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">${icon("mic")}<span style="flex:1">Prefer to speak? I will ask each detail one by one.</span><button class="btn btn-primary" type="button" data-voice>${icon("mic")} Fill by voice</button></div>`}<form class="card" novalidate>${customerFormHTML(c)}
    <div class="btn-row end" style="margin-top:18px"><a class="btn" href="${params.id ? `#/customers/${params.id}` : "#/customers"}">${icon("x")} Cancel</a>
    <button class="btn btn-primary btn-lg" type="submit">${icon("check")} ${params.id ? "Save changes" : "Save customer"}</button></div></form>`;
  const form = root.querySelector("form");
  bindCustomerForm(form);
  let dirty = false;
  root.querySelector("[data-voice]")?.addEventListener("click", () => {
    const typed = Object.fromEntries(Object.entries(formData(form)).filter(([k, v]) => v && !(k === "state" && v === "Tamil Nadu")));
    openVoiceCustomer({ initial: typed, onSaved: (saved) => { dirty = false; location.hash = `#/customers/${saved.id}`; } });
  });
  form.addEventListener("input", () => (dirty = true));
  ctx.onLeave(async () => !dirty || !!(await confirmDialog({ title: "Leave without saving?", message: "Your changes will be lost.", ok: "Leave", danger: true })));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    busy(form.querySelector("[type=submit]"), async () => {
      const saved = await saveCustomer(form, params.id, { onUseExisting: (x) => { dirty = false; location.hash = `#/customers/${x.id}`; } });
      if (saved) { dirty = false; location.hash = `#/customers/${saved.id}`; }
    });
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
