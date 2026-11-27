import { api, qs } from "../api.js";
import { icon } from "../icons.js";
import { loadCatalog } from "../app.js";
import { emptyHTML, errorHTML, esc, fdate, field, inr, isAdmin, loadingHTML, monthStart, num, today } from "../ui.js";

const MONEY = new Set(["taxable", "cgst", "sgst", "igst", "round_off", "total", "paid", "balance", "tax", "total_tax", "sales", "collected", "amount"]);
const DESCR = {
  sales: "Every bill with taxable value, GST split, paid and balance.",
  gst: "GST by rate, B2B/B2C and intra/inter-state — for GSTR-1 / 3B.",
  hsn: "HSN/SAC-wise quantity and tax — for the GSTR-1 HSN table.",
  outstanding: "Bills with money still to collect (all dates).",
  products: "What sold, how much, and for how much.",
  employees: "Customers, estimates, bills and collections per staff.",
  payments: "Receipts collected, by method.",
  estimates: "All estimates with status and the bill they became.",
};

export async function render(ctx) {
  const { root, query } = ctx;
  const meta = await api.get("/api/reports");
  let users = [];
  if (isAdmin()) { try { users = (await api.get("/api/admin/users")).users; } catch {} }
  const cat = await loadCatalog().catch(() => ({ products: [] }));
  let current = query.r || "sales";
  root.innerHTML = `
    ${meta.can_view_all ? "" : `<div class="info-box" style="margin-bottom:12px">${icon("user")}<span>These reports show <b>your own</b> estimates, bills and payments.</span></div>`}
    <div class="pill-tabs" data-tabs>${meta.reports.map((r) => `<button class="chip ${r.name === current ? "on" : ""}" data-r="${r.name}">${esc(r.title)}</button>`).join("")}</div>
    <div class="card" style="padding:14px 16px">
      <div class="filters" style="margin:0">
        ${field({ name: "from", label: "From", type: "date", value: monthStart(), attrs: "data-nohelper" })}
        ${field({ name: "to", label: "To", type: "date", value: today(), attrs: "data-nohelper" })}
        ${meta.can_view_all && users.length ? field({ name: "employee_id", label: "Employee", type: "select", options: [["", "All staff"], ...users.map((u) => [u.id, u.full_name])] }) : ""}
        ${field({ name: "product_id", label: "Product", type: "select", options: [["", "All products"], ...cat.products.map((p) => [p.id, p.name])] })}
        <button class="btn" data-csv>${icon("download")} Excel / CSV</button>
        <button class="btn" data-print>${icon("printer")} Print</button>
      </div>
    </div>
    <p class="muted small" data-desc style="margin:12px 2px"></p>
    <div data-out>${loadingHTML(2)}</div>`;
  const params = () => {
    const p = {};
    root.querySelectorAll(".filters [name]").forEach((el) => (p[el.name] = el.value));
    return p;
  };
  const load = async () => {
    const out = root.querySelector("[data-out]");
    root.querySelector("[data-desc]").textContent = DESCR[current] || "";
    out.innerHTML = loadingHTML(2);
    try {
      const d = await api.get(`/api/reports/${current}` + qs(params()));
      if (!d.rows.length) { out.innerHTML = `<div class="card">${emptyHTML("chart", "No data for these filters", "Try a wider date range.")}</div>`; return; }
      const cols = d.columns;
      const cell = (k, v) => {
        if (v === null || v === undefined) return "";
        if (MONEY.has(k) || k in { "Cash": 1, "UPI": 1, "Card": 1, "Cheque": 1, "Bank Transfer": 1 }) return inr(v);
        if (typeof v === "number") return num(v);
        if (/date$|^date|last_login/.test(k) && /^\d{4}-\d{2}-\d{2}/.test(v)) return fdate(v) + (v.length > 10 ? " " + v.slice(11, 16) : "");
        return esc(v);
      };
      const isNum = (k) => MONEY.has(k) || typeof d.rows[0][k] === "number";
      out.innerHTML = `
        <div class="grid g4 keep2" style="margin-bottom:14px">${Object.entries(d.totals).slice(0, 8).map(([k, v]) => `<div class="card stat"><div class="label">${esc(k.replaceAll("_", " "))}</div><div class="value" style="font-size:1.3rem">${["count", "converted", "estimates", "invoices"].includes(k) ? num(v) : typeof v === "number" ? inr(v) : esc(v)}</div></div>`).join("")}</div>
        <div class="table-wrap" data-printable><table class="table"><thead><tr>${cols.map((c) => `<th class="${isNum(c) ? "num" : ""}">${esc(c.replaceAll("_", " "))}</th>`).join("")}</tr></thead>
        <tbody>${d.rows.map((r) => `<tr>${cols.map((c) => `<td class="${isNum(c) ? "num" : ""}">${cell(c, r[c])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
        <div class="hint" style="margin-top:8px">${d.rows.length} rows</div>`;
    } catch (e) { out.innerHTML = errorHTML(e); }
  };
  root.querySelectorAll("[data-r]").forEach((b) => b.addEventListener("click", () => {
    current = b.dataset.r;
    root.querySelectorAll("[data-r]").forEach((x) => x.classList.toggle("on", x === b));
    history.replaceState(null, "", `#/reports?r=${current}`);
    load();
  }));
  root.querySelectorAll(".filters select, .filters input").forEach((el) => el.addEventListener("change", load));
  root.querySelector("[data-csv]").addEventListener("click", () => window.open(`/api/reports/${current}` + qs({ ...params(), format: "csv" }), "_blank"));
  root.querySelector("[data-print]").addEventListener("click", () => window.print());
  load();
}
