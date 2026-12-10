import { api, qs } from "../api.js";
import { icon } from "../icons.js";
import { L } from "../i18n.js";
import { badge, can, confirmDialog, debounce, emptyHTML, errorHTML, esc, fdate, fdatetime, field, inr, inr0, isAdmin, loadingHTML, pager, showError, toast } from "../ui.js";
import { bindPdfButtons, itemsHTML, openConvertDialog, openPaymentDialog, partiesHTML, paymentsHTML, pdfButtonsHTML, taxTableHTML, totalsHTML } from "./docs_common.js";

export async function render(ctx) {
  if (ctx.mode === "view") return renderView(ctx);
  return renderList(ctx);
}

async function renderList(ctx) {
  const { root, query } = ctx;
  ctx.setActions(`<a class="btn btn-primary" href="#/estimates/new">${icon("plus")} <span class="desktop-only">New Estimate</span></a>`);
  let status = query.status || "";
  root.innerHTML = `
    <div class="searchbox">${icon("search")}<input class="input" type="search" name="q" placeholder="Search estimate no., customer name or phone…" aria-label="Search estimates"></div>
    <div class="chips" style="margin:12px 0" data-st>
      ${[["", "All"], ["open", "Open"], ["converted", "Billed"], ["cancelled", "Cancelled"]].map(([v, l]) => `<button class="chip sm ${status === v ? "on" : ""}" data-v="${v}">${l}</button>`).join("")}
    </div>
    <div class="filters">${field({ name: "from", label: "From", type: "date", attrs: "data-nohelper" })}${field({ name: "to", label: "To", type: "date", attrs: "data-nohelper" })}</div>
    <div data-list>${loadingHTML()}</div>`;
  let page = 1;
  const v = (n) => root.querySelector(`[name=${n}]`).value;
  const load = async () => {
    const box = root.querySelector("[data-list]");
    try {
      const d = await api.get("/api/estimates" + qs({ q: v("q"), status, from: v("from"), to: v("to"), page }));
      if (!d.items.length) { box.innerHTML = emptyHTML("file", "No estimates found", "", `<a class="btn btn-primary btn-lg" href="#/estimates/new">${icon("plus")} New Estimate</a>`); return; }
      box.innerHTML = `<div class="list">${d.items.map((e) => `
        <a class="row-card" href="#/estimates/${e.id}"><div class="grow"><div class="t1">${esc(e.bill_name)}</div>
          <div class="t2">${esc(e.number)} · ${fdate(e.estimate_date)} · ${e.item_count} items · ${esc(e.created_by_name || "")}</div></div>
          <div class="amt">${inr0(e.grand_total)}${e.advance_paid ? `<div class="tiny muted">adv ${inr0(e.advance_paid)}</div>` : ""}<div>${badge(e.status)}</div></div>${icon("right")}</a>`).join("")}</div>`;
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
  const { root, params, query } = ctx;
  const e = (await api.get(`/api/estimates/${params.id}`)).estimate;
  ctx.setTitle(`Estimate ${e.number}`);
  root.innerHTML = `
    ${e.is_deleted ? `<div class="banner warn">${icon("trash")}<span>This estimate is deleted (recycle bin).</span></div>` : ""}
    ${query.new && !e.is_deleted ? `<div class="card send-panel">
      <div class="send-head">${icon("check")}<div><b>Estimate ${esc(e.number)} saved for ${esc(e.bill_name)}</b> · ${inr(e.grand_total)} incl. GST
        <div class="small muted">Send it to the customer <span class="ta" lang="ta">வாடிக்கையாளருக்கு அனுப்புங்கள்</span>${e.customer_email ? ` · ${esc(e.customer_email)}` : ""}</div></div></div>
      <div class="send-btns">${pdfButtonsHTML()}</div></div>` : ""}
    ${e.status === "converted" ? `<div class="info-box" style="margin-bottom:14px">${icon("ok")} Billed as <a href="#/invoices/${e.invoice_id}"><b>${esc(e.invoice_number)}</b></a></div>` : ""}
    ${e.status === "open" && e.expired ? `<div class="banner warn">${icon("clock")}<span>This estimate expired on ${fdate(e.valid_until)}. ${isAdmin() ? "" : "Press Edit and Save to refresh prices before billing."}</span></div>` : ""}
    <div class="btn-row doc-actions" style="margin-bottom:14px">
      ${e.can_convert ? `<button class="btn btn-success btn-lg" data-convert>${icon("receipt")} ${L("convert")}</button>` : ""}
      ${e.can_receive_advance ? `<button class="btn btn-lg" data-adv>${icon("wallet")} Receive advance</button>` : ""}
      ${e.can_edit ? `<a class="btn" href="#/estimates/${e.id}/edit">${icon("edit")} ${L("edit")}</a>` : ""}
      <a class="btn" href="#/estimates/${e.id}/copy">${icon("copy")} Copy as new</a>
      ${pdfButtonsHTML()}
      ${e.can_cancel ? `<button class="btn btn-danger" data-cancel>${icon("ban")} Cancel estimate</button>` : ""}
      ${e.can_delete ? `<button class="btn btn-danger" data-del>${icon("trash")} ${L("delete")}</button>` : ""}
      ${isAdmin() && e.is_deleted ? `<button class="btn" data-restore>${icon("undo")} Restore</button>` : ""}
    </div>
    <div class="grid doc-grid">
      <div class="doc">
        <div class="doc-head"><div class="grow"><div class="tiny muted">QUOTATION / ESTIMATE</div><div class="doc-num">${esc(e.number)}</div>
          <div class="small muted">${fdatetime(e.estimate_date + " " + e.estimate_time)} · valid till ${fdate(e.valid_until)} · by ${esc(e.created_by_name || "")}</div></div>
          <div>${badge(e.status)} ${badge(e.payment_status)}</div></div>
        <div class="doc-sec">${partiesHTML({ ...e, customer_code: e.customer_code })}</div>
        <div class="doc-sec">${itemsHTML(e.items)}</div>
        ${e.notes ? `<div class="doc-sec"><b>Notes</b><div class="small" style="white-space:pre-wrap">${esc(e.notes)}</div></div>` : ""}
        ${e.cancelled_reason ? `<div class="doc-sec"><b>Cancel reason</b><div class="small">${esc(e.cancelled_reason)}</div></div>` : ""}
      </div>
      <div class="stack">
        <div class="card">${totalsHTML(e)}
          ${e.advance_paid ? `<div class="divider"></div><div class="totals"><div class="tr"><span>Advance received</span><b>${inr(e.advance_paid)}</b></div><div class="tr"><span>Balance</span><b>${inr(e.balance)}</b></div></div>` : ""}
          ${taxTableHTML(e.tax_summary, e.supply_type)}</div>
        <div class="card"><div class="card-head"><h3>${icon("wallet")} Advance payments</h3></div><div data-pays>${paymentsHTML(e.payments)}</div></div>
      </div>
    </div>`;
  bindPdfButtons(root, "estimate", e);
  root.querySelector("[data-convert]")?.addEventListener("click", async () => {
    const inv = await openConvertDialog(e);
    if (inv) location.hash = `#/invoices/${inv.id}`;
  });
  root.querySelector("[data-adv]")?.addEventListener("click", () => openPaymentDialog({
    title: `Advance for ${e.number}`, url: `/api/estimates/${e.id}/payments`, maxAmount: e.balance, onSaved: () => renderView(ctx),
  }));
  root.querySelector("[data-cancel]")?.addEventListener("click", async () => {
    const r = await confirmDialog({ title: "Cancel this estimate?", message: "It stays in the records as cancelled. It cannot be billed after this.", ok: "Cancel estimate", danger: true, reason: true });
    if (!r) return;
    try { await api.post(`/api/estimates/${e.id}/cancel`, { reason: r.reason }); toast("Estimate cancelled", "ok"); renderView(ctx); } catch (err) { showError(root, err); }
  });
  root.querySelector("[data-del]")?.addEventListener("click", async () => {
    if (!(await confirmDialog({ title: "Delete estimate?", message: "It moves to the recycle bin and can be restored by the admin.", ok: "Delete", danger: true }))) return;
    try { await api.del(`/api/estimates/${e.id}`); toast("Estimate deleted", "ok"); location.hash = "#/estimates"; } catch (err) { showError(root, err); }
  });
  root.querySelector("[data-restore]")?.addEventListener("click", async () => {
    try { await api.post(`/api/estimates/${e.id}/restore`); toast("Restored", "ok"); renderView(ctx); } catch (err) { showError(root, err); }
  });
  root.querySelectorAll("[data-void]").forEach((b) => b.addEventListener("click", async () => {
    const r = await confirmDialog({ title: "Void this receipt?", message: "The amount will no longer count as paid.", ok: "Void receipt", danger: true, reason: "required" });
    if (!r) return;
    try { await api.post(`/api/payments/${b.dataset.void}/void`, { reason: r.reason }); toast("Receipt voided", "ok"); renderView(ctx); } catch (err) { showError(root, err); }
  }));
}
