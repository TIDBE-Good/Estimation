import { api, qs } from "../api.js";
import { icon } from "../icons.js";
import { badge, debounce, emptyHTML, errorHTML, esc, fdatetime, field, inr, loadingHTML, monthStart, pager, today } from "../ui.js";

export async function render(ctx) {
  const { root } = ctx;
  ctx.setActions(`<a class="btn btn-primary" href="#/invoices?status=due">${icon("wallet")} <span class="desktop-only">Collect payment</span></a>`);
  root.innerHTML = `
    <div class="searchbox">${icon("search")}<input class="input" type="search" name="q" placeholder="Search receipt no., customer, bill no.…" aria-label="Search payments"></div>
    <div class="filters" style="margin-top:12px">
      ${field({ name: "from", label: "From", type: "date", value: monthStart(), attrs: "data-nohelper" })}
      ${field({ name: "to", label: "To", type: "date", value: today(), attrs: "data-nohelper" })}
      ${field({ name: "method", label: "Method", type: "select", options: [["", "All methods"], "Cash", "UPI", "Card", "Bank Transfer", "Cheque"] })}
      <label class="check"><input type="checkbox" name="include_void"> Show voided</label>
    </div>
    <div data-list>${loadingHTML()}</div>`;
  let page = 1;
  const v = (n) => { const el = root.querySelector(`[name=${n}]`); return el.type === "checkbox" ? (el.checked ? 1 : "") : el.value; };
  const load = async () => {
    const box = root.querySelector("[data-list]");
    try {
      const d = await api.get("/api/payments" + qs({ q: v("q"), from: v("from"), to: v("to"), method: v("method"), include_void: v("include_void"), page }));
      if (!d.items.length) { box.innerHTML = emptyHTML("wallet", "No payments in these dates"); return; }
      box.innerHTML = `<div class="card stat" style="margin-bottom:12px"><div class="label">${icon("wallet")} Total received</div><div class="value">${inr(d.total_amount)}</div><div class="sub">${d.total} receipts</div></div>
        <div class="list">${d.items.map((p) => `<div class="row-card" style="cursor:default"><div class="grow"><div class="t1">${esc(p.customer_name)} ${p.is_void ? badge("void") : ""}</div>
          <div class="t2">${esc(p.receipt_no)} · ${fdatetime(p.paid_at)} · ${esc(p.method)}${p.reference ? " · " + esc(p.reference) : ""} · ${p.invoice_id ? `<a href="#/invoices/${p.invoice_id}">${esc(p.invoice_number)}</a>` : `<a href="#/estimates/${p.estimate_id}">${esc(p.estimate_number)} (advance)</a>`}</div></div>
          <div class="amt">${inr(p.amount)}</div><a class="btn btn-sm" target="_blank" rel="noopener" href="/api/pdf/receipt/${p.id}" title="Receipt PDF">${icon("download")}</a></div>`).join("")}</div>`;
      box.appendChild(pager(d.total, d.page, d.size, (p) => { page = p; load(); }));
    } catch (e) { box.innerHTML = errorHTML(e); }
  };
  root.querySelector("[name=q]").addEventListener("input", debounce(() => { page = 1; load(); }));
  root.querySelectorAll(".filters input, .filters select").forEach((x) => x.addEventListener("change", () => { page = 1; load(); }));
  load();
}
