// Shared pieces for estimates & invoices: preview, convert dialog, payment dialog, PDF actions.
import { api } from "../api.js";
import { icon } from "../icons.js";
import { badge, busy, can, describeItem, esc, fdate, fdatetime, field, formData, inr, isAdmin, modal, num, nowTime, printPdf, qtyText, rateUnit, sharePdf, showError, store, today, toast, uid, whatsappPdf, addDays } from "../ui.js";

export function totalsHTML(d) {
  const intra = d.supply_type === "intra";
  return `<div class="totals">
    <div class="tr"><span>Subtotal</span><b>${inr(d.subtotal)}</b></div>
    ${d.discount_amount ? `<div class="tr"><span>Discount${d.discount_type === "percent" ? ` (${num(d.discount_value, 2)}%)` : ""}</span><b>−${inr(d.discount_amount)}</b></div>` : ""}
    <div class="tr"><span>Taxable value</span><b>${inr(d.taxable_amount)}</b></div>
    ${intra ? `<div class="tr"><span>CGST</span><b>${inr(d.cgst)}</b></div><div class="tr"><span>SGST</span><b>${inr(d.sgst)}</b></div>`
      : `<div class="tr"><span>IGST</span><b>${inr(d.igst)}</b></div>`}
    ${d.round_off ? `<div class="tr muted"><span>Round off</span><span>${d.round_off > 0 ? "+" : "−"}${inr(Math.abs(d.round_off))}</span></div>` : ""}
    <div class="tr grand"><span>Grand Total</span><span>${inr(d.grand_total)}</span></div>
  </div>`;
}

export function taxTableHTML(summary, supply) {
  if (!summary?.length) return "";
  const intra = supply === "intra";
  return `<div class="table-wrap" style="margin-top:12px"><table class="table tax-table"><thead><tr><th>HSN @ GST</th><th class="num">Taxable</th>${intra ? '<th class="num">CGST</th><th class="num">SGST</th>' : '<th class="num">IGST</th>'}</tr></thead><tbody>
    ${summary.map((g) => `<tr><td>${esc(g.hsn)} @ ${num(g.gst_rate, 2)}%</td><td class="num">${inr(g.taxable)}</td>${intra ? `<td class="num">${inr(g.cgst)} <span class="tiny muted">${num(g.gst_rate / 2, 2)}%</span></td><td class="num">${inr(g.sgst)}</td>` : `<td class="num">${inr(g.igst)}</td>`}</tr>`).join("")}</tbody></table></div>`;
}

/** How a line's amount is worked out, step by step: size → measure → × rate → − discount → + GST = total. */
export function calcText(it) {
  const n = (v) => num(v, 3);
  const unitWord = esc(it.unit || "");
  let measure;
  if (it.pricing_basis === "sqft") measure = `${n(it.length)}′ × ${n(it.width)}′ = ${n(it.length * it.width)} sq.ft each × ${n(it.qty)} ${unitWord} = <b>${n(it.measure)} sq.ft</b>`;
  else if (it.pricing_basis === "cft") measure = `${n(it.length)}′ × ${n(it.width)}″ × ${n(it.thickness)}″ ÷ 144 = ${n((it.length * it.width * it.thickness) / 144)} cu.ft each × ${n(it.qty)} ${unitWord} = <b>${n(it.measure)} cu.ft</b>`;
  else if (it.pricing_basis === "rft") measure = `${n(it.length)}′ each × ${n(it.qty)} ${unitWord} = <b>${n(it.measure)} r.ft</b>`;
  else measure = `<b>${n(it.qty)} ${unitWord}</b>`;
  const gst = Number(it.cgst || 0) + Number(it.sgst || 0) + Number(it.igst || 0);
  const parts = [`${measure} × ${inr(it.rate)}${rateUnit(it)} = <b>${inr(it.gross)}</b>`];
  if (Number(it.discount) > 0) parts.push(`− discount ${inr(it.discount)} = ${inr(it.taxable)}`);
  if (it.total != null) parts.push(`+ GST ${num(it.gst_rate)}% ${inr(gst)} = <b>${inr(it.total)}</b>`);
  return parts.join(" ");
}

export function itemsHTML(items) {
  return `<div class="doc-lines">${items.map((it) => `
    <div class="dl"><div><b>${it.line_no}. ${esc(it.name)}</b> ${it.kind === "service" ? '<span class="badge muted">service</span>' : ""}
      <div class="small muted">${esc(describeItem(it))}</div>
      <div class="small">${qtyText(it)} × ${inr(it.rate)}${rateUnit(it)}${it.discount ? ` · disc −${inr(it.discount)}` : ""} · GST ${num(it.gst_rate)}%${it.hsn ? ` · HSN ${esc(it.hsn)}` : ""}</div>
      <div class="calc-line">${icon("rupee")}<span>${calcText(it)}</span></div>
      ${it.notes ? `<div class="small muted">Note: ${esc(it.notes)}</div>` : ""}</div>
      <div class="right"><b class="mono">${inr(it.total)}</b><div class="tiny muted">taxable ${inr(it.taxable)}</div></div></div>`).join("")}</div>`;
}

export function partiesHTML(d) {
  return `<div class="grid g2">
    <div><div class="tiny muted">BILL TO</div><b>${esc(d.bill_name)}</b> <span class="muted small">${esc(d.customer_code || "")}</span>
      <div class="small">${icon("phone")} ${esc(d.bill_phone || "")}</div>${d.bill_gstin ? `<div class="small">GSTIN ${esc(d.bill_gstin)}</div>` : ""}
      ${d.billing_address ? `<div class="small muted">${esc(d.billing_address)}</div>` : ""}</div>
    <div><div class="tiny muted">DELIVER TO</div><div class="small">${esc(d.delivery_address || d.billing_address || "Same as billing")}</div>
      <div class="small" style="margin-top:6px">Place of supply: <b>${esc(d.place_state)} (${esc(d.place_state_code)})</b></div>
      <div class="small">${d.supply_type === "intra" ? "CGST + SGST (within Tamil Nadu)" : "IGST (inter-state)"}</div></div>
  </div>`;
}

export function pdfButtonsHTML() {
  return `<button class="btn" data-doc="pdf">${icon("download")} PDF</button>
    <button class="btn" data-doc="print">${icon("printer")} Print</button>
    <button class="btn" data-doc="share">${icon("share")} Share PDF</button>
    <button class="btn btn-wa-soft" type="button" data-doc="wa" title="Send the PDF to the customer on WhatsApp">${icon("chat")} WhatsApp PDF</button>
    <a class="btn" data-doc="mail">${icon("mail")} Email</a>`;
}

export function bindPdfButtons(root, kind, d) {
  const url = `/api/pdf/${kind}/${d.id}`;
  const fname = `${kind === "invoice" ? "Invoice" : "Quotation"}_${d.number.replaceAll("/", "-")}.pdf`;
  const company = store.meta.settings.company_name;
  const msg = kind === "invoice"
    ? `Dear ${d.bill_name}, thank you for your purchase. Invoice ${d.number} dated ${fdate(d.invoice_date)}: total ${inr(d.grand_total)}, paid ${inr(d.amount_paid)}, balance ${inr(d.balance)}. — ${company}, ${store.meta.settings.phones}`
    : `Dear ${d.bill_name}, please find our quotation ${d.number} dated ${fdate(d.estimate_date)} for ${inr(d.grand_total)} (incl. GST), valid till ${fdate(d.valid_until)}. — ${company}, ${store.meta.settings.phones}`;
  // the buttons can appear more than once on a page (toolbar + "send it to the customer" panel)
  const each = (sel, fn) => root.querySelectorAll(sel).forEach(fn);
  each('[data-doc="pdf"]', (b) => b.addEventListener("click", () => window.open(url + "?download=1", "_blank")));
  each('[data-doc="print"]', (b) => b.addEventListener("click", () => printPdf(url)));
  each('[data-doc="share"]', (b) => b.addEventListener("click", () => sharePdf(url, fname, msg)));
  // WhatsApp: the PDF itself goes to the customer (share sheet), or their chat opens with the PDF downloaded to attach
  each('[data-doc="wa"]', (b) => b.addEventListener("click", () => whatsappPdf({
    url, filename: fname, phone: d.customer_whatsapp || d.bill_phone, name: d.bill_name, text: msg,
    what: kind === "invoice" ? "invoice" : "quotation",
  })));
  // Email: a ready-written mail to the customer; the PDF is downloaded at the same time so it can be attached
  const subject = `${kind === "invoice" ? "Invoice" : "Quotation"} ${d.number} – ${company}`;
  const body = `${msg}\n\nThe ${kind === "invoice" ? "invoice" : "quotation"} PDF (${fname}) is attached.`;
  each('[data-doc="mail"]', (a) => {
    a.href = `mailto:${encodeURIComponent(d.customer_email || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    a.addEventListener("click", () => {
      window.open(url + "?download=1", "_blank");
      toast(d.customer_email ? `PDF downloaded — attach ${fname} to the email` : `PDF downloaded — type the customer's email and attach ${fname}`, "ok");
    });
  });
}

function methodChips(name, value, includeCredit = false) {
  const list = store.meta.payment_methods.filter((m) => includeCredit || m !== "Credit");
  return `<div class="chips" data-chips="${name}">${list.map((m) => `<button type="button" class="chip ${m === value ? "on" : ""}" data-v="${esc(m)}">${esc(m === "Credit" ? "Pay later (credit)" : m)}</button>`).join("")}</div><input type="hidden" name="${name}" value="${esc(value)}">`;
}
function bindChips(root) {
  root.querySelectorAll("[data-chips]").forEach((box) => {
    const hidden = root.querySelector(`input[name="${box.dataset.chips}"]`);
    box.querySelectorAll("[data-v]").forEach((b) => b.addEventListener("click", () => {
      hidden.value = b.dataset.v;
      box.querySelectorAll("[data-v]").forEach((x) => x.classList.toggle("on", x === b));
      hidden.dispatchEvent(new Event("change", { bubbles: true }));
    }));
  });
}

/** Convert estimate -> invoice. Always asks for confirmation; returns invoice or null. */
export function openConvertDialog(est) {
  return new Promise((resolve) => {
    const balance = Math.max(0, est.grand_total - (est.advance_paid || 0));
    const canPay = can("perm_record_payment");
    const due = addDays(today(), Number(store.meta.settings.invoice_due_days || 0));
    const m = modal({
      title: `${icon("convert")} Make bill from ${esc(est.number)}`, size: "wide",
      body: `<form novalidate class="stack">
        <div class="info-box">${icon("info")}<div>All items, sizes, rates and GST are copied from the estimate — nothing to type again. Total <b>${inr(est.grand_total)}</b>${est.advance_paid ? `, advance received <b>${inr(est.advance_paid)}</b>` : ""}.</div></div>
        <div class="form-grid">
          ${field({ name: "invoice_date", label: "Bill date", type: "date", value: today(), required: true, attrs: "data-nohelper" })}
          ${field({ name: "invoice_time", label: "Time", type: "time", value: nowTime(), attrs: "data-nohelper" })}
          ${field({ name: "purchase_date", label: "Purchase / delivery date", type: "date", value: today(), attrs: "data-nohelper" })}
          ${field({ name: "due_date", label: "Payment due date", type: "date", value: due, attrs: "data-nohelper" })}
        </div>
        <div class="field"><label>Payment method</label>${methodChips("payment_method", "Cash", true)}</div>
        ${canPay ? `<div class="form-grid">
          <div class="field" data-field="payment_amount"><label>Amount received now (₹)</label>
            <div style="display:flex;gap:8px"><input class="input" name="payment_amount" type="number" step="any" min="0" inputmode="decimal" value="" placeholder="0">
            <button type="button" class="btn" data-full>Full ${inr(balance)}</button></div><div class="hint">Leave empty if the customer will pay later.</div><div class="field-error" hidden></div></div>
          ${field({ name: "payment_reference", label: "UPI / cheque / transaction no.", placeholder: "Optional" })}
        </div>` : `<div class="hint">You can take payments later from the bill (ask admin for permission).</div>`}
        <div class="form-grid">
          ${field({ name: "billing_address", label: "Billing address", type: "textarea", value: est.billing_address || "" })}
          ${field({ name: "delivery_address", label: "Delivery address", type: "textarea", value: est.delivery_address || "" })}
          ${field({ name: "notes", label: "Notes on bill", type: "textarea", value: est.notes || "", full: true })}
        </div></form>`,
      foot: `<button class="btn" data-close>${icon("x")} Cancel</button><button class="btn btn-success btn-lg" data-ok>${icon("check")} Confirm & create bill</button>`,
      onClose: (r) => resolve(r || null),
    });
    const form = m.el.querySelector("form");
    bindChips(form);
    m.el.querySelector("[data-full]")?.addEventListener("click", () => { form.querySelector("[name=payment_amount]").value = balance.toFixed(2); });
    const token = uid();
    m.el.querySelector("[data-ok]").addEventListener("click", (e) => busy(e.currentTarget, async () => {
      try {
        const d = { ...formData(form), client_token: token };
        const r = await api.post(`/api/estimates/${est.id}/convert`, d);
        toast(`Bill ${r.invoice.number} created`, "ok");
        m.close(r.invoice);
      } catch (err) { showError(form, err); }
    }));
  });
}

/** Receive a payment (advance on estimate or payment on invoice). */
export function openPaymentDialog({ title, url, maxAmount, onSaved }) {
  const m = modal({
    title: `${icon("wallet")} ${esc(title)}`, size: "narrow",
    body: `<form novalidate class="stack">
      <div class="info-box">${icon("info")} Balance: <b>${inr(maxAmount)}</b></div>
      <div class="field" data-field="amount"><label class="req">Amount received (₹) <small class="ta" lang="ta">பெற்ற தொகை</small></label>
        <input class="input" name="amount" type="number" step="any" min="0" inputmode="decimal" style="font-size:1.4rem;font-weight:800">
        <button type="button" class="btn btn-sm" data-full style="margin-top:6px;align-self:flex-start">Full balance ${inr(maxAmount)}</button><div class="field-error" hidden></div></div>
      <div class="field" data-field="method"><label>Payment method</label>${methodChips("method", "Cash")}<div class="field-error" hidden></div></div>
      ${field({ name: "reference", label: "UPI / cheque / transaction no.", placeholder: "Needed for cheque & bank transfer" })}
      <div class="form-grid">${field({ name: "paid_date", label: "Date", type: "date", value: today(), attrs: "data-nohelper" })}${field({ name: "paid_time", label: "Time", type: "time", value: nowTime(), attrs: "data-nohelper" })}</div>
      ${field({ name: "notes", label: "Notes", placeholder: "Optional" })}</form>`,
    foot: `<button class="btn" data-close>${icon("x")} Cancel</button><button class="btn btn-success btn-lg" data-ok>${icon("check")} Save payment</button>`,
  });
  const form = m.el.querySelector("form");
  bindChips(form);
  form.querySelector("[data-full]").addEventListener("click", () => { form.querySelector("[name=amount]").value = Number(maxAmount).toFixed(2); });
  const token = uid();
  m.el.querySelector("[data-ok]").addEventListener("click", (e) => busy(e.currentTarget, async () => {
    try {
      const r = await api.post(url, { ...formData(form), client_token: token });
      toast("Payment saved — receipt ready", "ok");
      m.close();
      onSaved && onSaved(r);
    } catch (err) { showError(form, err); }
  }));
}

export function paymentsHTML(payments) {
  if (!payments?.length) return `<div class="muted small">No payments yet.</div>`;
  return `<div class="list">${payments.map((p) => `<div class="row-card pay-card" style="cursor:default">
    <div class="grow"><div class="t1">${esc(p.receipt_no)} ${p.is_void ? badge("void") : ""}</div>
    <div class="t2">${fdatetime(p.paid_at)} · ${esc(p.method)}${p.reference ? " · " + esc(p.reference) : ""} · by ${esc(p.created_by_name || "")}</div>
    ${p.is_void ? `<div class="tiny" style="color:var(--danger)">Void: ${esc(p.void_reason || "")}</div>` : ""}</div>
    <div class="amt">${inr(p.amount)}</div>
    <a class="btn btn-sm" href="/api/pdf/receipt/${p.id}" target="_blank" rel="noopener" title="Receipt PDF">${icon("download")}</a>
    ${isAdmin() && !p.is_void ? `<button class="btn btn-sm btn-danger" data-void="${p.id}" title="Void receipt">${icon("ban")}</button>` : ""}
  </div>`).join("")}</div>`;
}
