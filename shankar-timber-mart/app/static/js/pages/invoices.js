import { api, qs } from "../api.js";
import { icon } from "../icons.js";
import { L } from "../i18n.js";
import { badge, busy, confirmDialog, debounce, emptyHTML, errorHTML, esc, fdate, fdatetime, field, formData, inr, inr0, loadingHTML, modal, pager, showError, store, toast } from "../ui.js";
import { bindPdfButtons, itemsHTML, openPaymentDialog, partiesHTML, paymentsHTML, pdfButtonsHTML, taxTableHTML, totalsHTML } from "./docs_common.js";

export async function render(ctx) {
  if (ctx.mode === "view") return renderView(ctx);
  return renderList(ctx);
}

async function renderList(ctx) {
  const { root, query } = ctx;
  let status = query.status || "";
  root.innerHTML = `
    <div class="searchbox">${icon("search")}<input class="input" type="search" name="q" placeholder="Search bill no., customer, phone, GSTIN…" aria-label="Search bills"></div>
    <div class="chips" style="margin:12px 0" data-st>
      ${[["", "All"], ["due", "To collect"], ["overdue", "Overdue"], ["unpaid", "Unpaid"], ["partial", "Part paid"], ["paid", "Paid"], ["cancelled", "Cancelled"]].map(([v, l]) => `<button class="chip sm ${status === v ? "on" : ""}" data-v="${v}">${l}</button>`).join("")}
    </div>
    <div class="filters">${field({ name: "from", label: "From", type: "date", attrs: "data-nohelper" })}${field({ name: "to", label: "To", type: "date", attrs: "data-nohelper" })}</div>
    <div data-list>${loadingHTML()}</div>`;
  let page = 1;
  const v = (n) => root.querySelector(`[name=${n}]`).value;
  const load = async () => {
    const box = root.querySelector("[data-list]");
    try {
      const d = await api.get("/api/invoices" + qs({ q: v("q"), status, from: v("from"), to: v("to"), page }));
      if (!d.items.length) { box.innerHTML = emptyHTML("receipt", status === "due" ? "Nothing to collect" : "No bills found", "Bills are made from estimates — open an estimate and tap “Make Invoice”.", `<a class="btn btn-primary" href="#/estimates">${icon("file")} Go to estimates</a>`); return; }
      box.innerHTML = `<div class="list">${d.items.map((i) => `
        <a class="row-card" href="#/invoices/${i.id}"><div class="grow"><div class="t1">${esc(i.bill_name)}</div>
          <div class="t2">${esc(i.number)} · ${fdatetime(i.invoice_date + " " + i.invoice_time)} · ${esc(i.created_by_name || "")}</div></div>
          <div class="amt">${inr0(i.grand_total)}${i.balance > 0 && i.status !== "cancelled" ? `<div class="tiny" style="color:var(--danger)">due ${inr0(i.balance)}</div>` : ""}<div>${badge(i.status)}</div></div>${icon("right")}</a>`).join("")}</div>`;
      box.appendChild(pager(d.total, d.page, d.size, (p) => { page = p; load(); }));
    } catch (e) { box.innerHTML = errorHTML(e); }
  };
  root.querySelector("[name=q]").addEventListener("input", debounce(() => { page = 1; load(); }));
  root.querySelectorAll("[name=from],[name=to]").forEach((x) => x.addEventListener("change", () => { page = 1; load(); }));
  root.querySelectorAll("[data-st] [data-v]").forEach((b) => b.addEventListener("click", () => {
    status = b.dataset.v; page = 1;
    root.querySelectorAll("[data-st] [data-v]").forEach((x) => x.classList.toggle("on", x === b));
    load();
  }));
  load();
}

async function renderView(ctx) {
  const { root, params } = ctx;
  const inv = (await api.get(`/api/invoices/${params.id}`)).invoice;
  ctx.setTitle(`Bill ${inv.number}`);
  root.innerHTML = `
    ${inv.status === "cancelled" ? `<div class="error-box" style="margin-bottom:14px">${icon("ban")} Cancelled on ${fdatetime(inv.cancelled_at)} — ${esc(inv.cancel_reason || "")}</div>` : ""}
    ${inv.overdue ? `<div class="banner warn">${icon("clock")}<span>Payment overdue since ${fdate(inv.due_date)}</span></div>` : ""}
    <div class="btn-row doc-actions" style="margin-bottom:14px">
      ${inv.can_receive_payment ? `<button class="btn btn-success btn-lg" data-pay>${icon("wallet")} ${L("receivePayment")}</button>` : ""}
      ${pdfButtonsHTML()}
      ${inv.can_edit ? `<button class="btn" data-edit>${icon("edit")} Due date / notes</button>` : ""}
      <a class="btn" href="#/customers/${inv.customer_id}">${icon("user")} Customer</a>
      ${inv.can_cancel ? `<button class="btn btn-danger" data-cancel>${icon("ban")} Cancel bill</button>` : ""}
    </div>
    <div class="grid doc-grid">
      <div class="doc">
        <div class="doc-head"><div class="grow"><div class="tiny muted">TAX INVOICE</div><div class="doc-num">${esc(inv.number)}</div>
          <div class="small muted">${fdatetime(inv.invoice_date + " " + inv.invoice_time)} · purchase ${fdate(inv.purchase_date)} · due ${fdate(inv.due_date)}</div>
          <div class="small muted">${esc(inv.payment_method || "")} · by ${esc(inv.created_by_name || "")}${inv.estimate_number ? ` · from <a href="#/estimates/${inv.estimate_id}">${esc(inv.estimate_number)}</a>` : ""}</div></div>
          <div>${badge(inv.status)}</div></div>
        <div class="doc-sec">${partiesHTML(inv)}</div>
        <div class="doc-sec">${itemsHTML(inv.items)}</div>
        ${inv.notes ? `<div class="doc-sec"><b>Notes</b><div class="small" style="white-space:pre-wrap">${esc(inv.notes)}</div></div>` : ""}
      </div>
      <div class="stack">
        <div class="card">${totalsHTML(inv)}<div class="divider"></div>
          <div class="totals"><div class="tr"><span>Paid</span><b style="color:var(--success)">${inr(inv.amount_paid)}</b></div>
          <div class="tr" style="font-size:1.2rem"><span>Balance due</span><b style="color:${inv.balance > 0 ? "var(--danger)" : "inherit"}">${inr(inv.balance)}</b></div></div>
          ${taxTableHTML(inv.tax_summary, inv.supply_type)}</div>
        <div class="card"><div class="card-head"><h3>${icon("wallet")} Payments</h3></div>${paymentsHTML(inv.payments)}</div>
      </div>
    </div>`;
  bindPdfButtons(root, "invoice", inv);
  root.querySelector("[data-pay]")?.addEventListener("click", () => openPaymentDialog({
    title: `Payment for ${inv.number}`, url: `/api/invoices/${inv.id}/payments`, maxAmount: inv.balance, onSaved: () => renderView(ctx),
  }));
  root.querySelector("[data-edit]")?.addEventListener("click", () => {
    const m = modal({
      title: `${icon("edit")} Bill details`, size: "narrow",
      body: `<form class="stack" novalidate>
        <div class="hint">Items, rates and GST on a bill cannot be changed (GST rule). Cancel and re-bill if those are wrong.</div>
        ${field({ name: "due_date", label: "Due date", type: "date", value: inv.due_date || inv.invoice_date, attrs: "data-nohelper" })}
        ${field({ name: "payment_method", label: "Payment terms", type: "select", value: inv.payment_method, options: store.meta.payment_methods })}
        ${field({ name: "delivery_address", label: "Delivery address", type: "textarea", value: inv.delivery_address || "" })}
        ${field({ name: "notes", label: "Notes", type: "textarea", value: inv.notes || "" })}</form>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-ok>${icon("check")} Save</button>`,
    });
    const form = m.el.querySelector("form");
    m.el.querySelector("[data-ok]").addEventListener("click", (e) => busy(e.currentTarget, async () => {
      try { await api.put(`/api/invoices/${inv.id}`, formData(form)); m.close(); toast("Saved", "ok"); renderView(ctx); } catch (err) { showError(form, err); }
    }));
  });
  root.querySelector("[data-cancel]")?.addEventListener("click", async () => {
    const r = await confirmDialog({ title: "Cancel this bill?", message: "A cancelled bill stays in the records (GST rule) but is not counted in sales. All receipts must be voided first.", ok: "Cancel bill", danger: true, reason: "required" });
    if (!r) return;
    try { await api.post(`/api/invoices/${inv.id}/cancel`, { reason: r.reason }); toast("Bill cancelled", "ok"); renderView(ctx); } catch (err) { showError(root, err); }
  });
  root.querySelectorAll("[data-void]").forEach((b) => b.addEventListener("click", async () => {
    const r = await confirmDialog({ title: "Void this receipt?", message: "The amount will be added back to the balance.", ok: "Void receipt", danger: true, reason: "required" });
    if (!r) return;
    try { await api.post(`/api/payments/${b.dataset.void}/void`, { reason: r.reason }); toast("Receipt voided", "ok"); renderView(ctx); } catch (err) { showError(root, err); }
  }));
}
