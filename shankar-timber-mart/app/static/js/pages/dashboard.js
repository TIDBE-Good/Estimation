import { api, qs } from "../api.js";
import { icon } from "../icons.js";
import { L } from "../i18n.js";
import { loadCatalog } from "../app.js";
import { badge, barChart, bindChartTips, can, emptyHTML, errorHTML, esc, fdate, field, inr, inr0, isAdmin, loadingHTML, monthStart, num, store, today, addDays } from "../ui.js";

export async function render(ctx) {
  const { root } = ctx;
  ctx.setTitle(`Welcome, ${store.user.full_name.split(" ")[0]}`);
  const canAll = can("perm_view_reports");
  let users = [];
  if (isAdmin()) { try { users = (await api.get("/api/admin/users")).users; } catch {} }
  const cat = await loadCatalog().catch(() => ({ products: [] }));
  const goods = cat.products.filter((p) => !["Charges", "Timber Services"].includes((cat.categories.find((c) => c.id === p.category_id) || {}).name));

  root.innerHTML = `
    <div class="tiles">
      <a class="tile primary" href="#/estimates/new"><span class="tile-ic">${icon("plus")}</span>${L("newEstimate")}</a>
      ${isAdmin() ? `<a class="tile" href="#/customers/new"><span class="tile-ic">${icon("userPlus")}</span>${L("newCustomer")}</a>
      <a class="tile" href="#/customers"><span class="tile-ic">${icon("search")}</span>${L("findCustomer")}</a>` : ""}
      <a class="tile" href="#/estimates"><span class="tile-ic">${icon("file")}</span>${L("estimates")}</a>
      <a class="tile" href="#/invoices"><span class="tile-ic">${icon("receipt")}</span>${L("invoices")}</a>
      <a class="tile" href="#/invoices?status=due"><span class="tile-ic">${icon("wallet")}</span>${L("receivePayment")}</a>
      ${isAdmin() ? `<a class="tile" href="#/admin/prices"><span class="tile-ic">${icon("rupee")}</span>${L("priceList")}</a>` : ""}
      <a class="tile" href="#/reports"><span class="tile-ic">${icon("chart")}</span>${L("reports")}</a>
    </div>
    <div data-ai-brief style="margin-top:16px"></div>
    <div class="section-title"><h2>${canAll ? "Business summary" : "My summary"}</h2></div>
    <div class="card" style="padding:14px 16px">
      <div class="chips" style="margin-bottom:10px" data-quick>
        <button class="chip sm" data-q="today">Today</button>
        <button class="chip sm on" data-q="month">This month</button>
        <button class="chip sm" data-q="30">Last 30 days</button>
        <button class="chip sm" data-q="fy">This financial year</button>
      </div>
      <div class="filters" style="margin:0">
        ${field({ name: "from", label: "From", type: "date", value: monthStart(), attrs: "data-nohelper" })}
        ${field({ name: "to", label: "To", type: "date", value: today(), attrs: "data-nohelper" })}
        ${isAdmin() ? field({ name: "employee_id", label: "Employee", type: "select", options: [["", "All staff"], ...users.map((u) => [u.id, u.full_name])] }) : ""}
        ${field({ name: "product_id", label: "Product", type: "select", options: [["", "All products"], ...goods.map((p) => [p.id, p.name])] })}
      </div>
    </div>
    <div data-dash style="margin-top:16px">${loadingHTML(3)}</div>`;

  import("../agent.js").then((m) => m.renderHighlights(root.querySelector("[data-ai-brief]"))).catch(() => {});
  const f = (n) => root.querySelector(`[name=${n}]`);
  const load = async () => {
    const box = root.querySelector("[data-dash]");
    box.innerHTML = loadingHTML(3);
    try {
      const d = await api.get("/api/dashboard" + qs({ from: f("from").value, to: f("to").value, employee_id: f("employee_id")?.value, product_id: f("product_id").value }));
      box.innerHTML = view(d, canAll);
      bindChartTips(box);
    } catch (e) { box.innerHTML = errorHTML(e); }
  };
  root.querySelectorAll(".filters select, .filters input").forEach((el) => el.addEventListener("change", () => {
    root.querySelectorAll("[data-q]").forEach((c) => c.classList.remove("on"));
    load();
  }));
  root.querySelectorAll("[data-q]").forEach((b) => b.addEventListener("click", () => {
    const t = today();
    const q = b.dataset.q;
    let from = monthStart();
    if (q === "today") from = t;
    if (q === "30") from = addDays(t, -29);
    if (q === "fy") { const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)); from = `${m >= 4 ? y : y - 1}-04-01`; }
    f("from").value = from; f("to").value = t;
    root.querySelectorAll("[data-q]").forEach((c) => c.classList.toggle("on", c === b));
    load();
  }));
  load();
}

function stat(label, value, sub = "", ic = "info") {
  return `<div class="card stat"><div class="label">${icon(ic)} ${label}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div>`;
}

function view(d, canAll) {
  const e = d.estimates, s = d.sales, st = d.invoice_status || {};
  const trend = d.sales_trend.map((r) => ({ label: r.period.length === 7 ? r.period : fdate(r.period), short: r.period.length === 7 ? r.period.slice(5) + "/" + r.period.slice(2, 4) : r.period.slice(8), value: r.sales }));
  const growth = d.customer_growth.map((g) => ({ label: g.month, short: ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(g.month.slice(5))], value: g.new }));
  const topMax = Math.max(1, ...d.top_products.map((p) => p.total));
  const bl = { sqft: "sq.ft", cft: "cu.ft", rft: "r.ft" };
  return `
  <div class="grid g4 keep2">
    ${stat("Estimates today", num(e.today), `This month: <b>${num(e.this_month)}</b> · All time: ${num(e.total_all)}`, "file")}
    ${stat("Conversion rate", `${num(e.conversion_rate, 1)}%`, `${num(e.converted)} of ${num(e.in_range)} estimates billed`, "convert")}
    ${stat("Sales (selected dates)", inr0(s.sales), `${num(s.invoices)} bills · Today ${inr0(s.today)}`, "rupee")}
    ${stat("Money collected", inr0(d.collected), "Payments received in these dates", "wallet")}
    ${stat("Outstanding", inr0(d.outstanding.amount), `${num(d.outstanding.invoices)} bills pending${d.outstanding.overdue ? ` · <b style="color:var(--danger)">${inr0(d.outstanding.overdue)} overdue</b>` : ""}`, "clock")}
    ${stat("GST collected", inr0(s.gst_total), `CGST ${inr0(s.cgst)} · SGST ${inr0(s.sgst)} · IGST ${inr0(s.igst)}`, "percent")}
    ${stat("Bills by status", `<span style="font-size:1.05rem">${badge("paid", `${st.paid || 0} paid`)} ${badge("partial", `${st.partial || 0} part`)} ${badge("unpaid", `${st.unpaid || 0} unpaid`)}</span>`, st.cancelled ? `${st.cancelled} cancelled` : "", "receipt")}
    ${stat("Customers", num(d.total_customers), `${num(growth.at(-1)?.value || 0)} new this month`, "users")}
  </div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card"><div class="card-head"><h3>Sales</h3><span class="muted small">${fdate(d.range.from)} – ${fdate(d.range.to)}</span></div>${barChart(trend, { fmt: (v) => inr(v) })}</div>
    <div class="card"><div class="card-head"><h3>New customers per month</h3><span class="muted small">last 12 months</span></div>${barChart(growth, { fmt: (v) => `${v} customers` })}</div>
  </div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card"><div class="card-head"><h3>Top-selling products</h3></div>
      ${d.top_products.length ? d.top_products.map((p) => `<div class="hbar"><div><b>${esc(p.name)}</b><div class="small muted">${num(p.measure)} ${bl[p.pricing_basis] || esc(p.unit)} · ${p.invoices} bills</div></div><div class="nowrap"><b>${inr0(p.total)}</b></div><div class="track"><div class="fill" style="width:${(p.total / topMax) * 100}%"></div></div></div>`).join("") : emptyHTML("package", "No sales yet", "Top products show up after the first bill.")}
    </div>
    <div class="card"><div class="card-head"><h3>Recent bills</h3><a class="btn btn-sm" href="#/invoices">See all ${icon("right")}</a></div>
      ${d.recent_invoices.length ? `<div class="list">${d.recent_invoices.map((i) => `<a class="row-card" href="#/invoices/${i.id}"><div class="grow"><div class="t1">${esc(i.bill_name)}</div><div class="t2">${esc(i.number)} · ${fdate(i.invoice_date)} · ${esc(i.created_by_name || "")}</div></div><div class="amt">${inr0(i.grand_total)}<div>${badge(i.status)}</div></div></a>`).join("")}</div>` : emptyHTML("receipt", "No bills yet", "", `<a class="btn btn-primary" href="#/estimates/new">${icon("plus")} New Estimate</a>`)}
    </div>
  </div>
  <div class="grid ${canAll ? "g2" : ""}" style="margin-top:16px">
    <div class="card"><div class="card-head"><h3>Recent estimates</h3><a class="btn btn-sm" href="#/estimates">See all ${icon("right")}</a></div>
      ${d.recent_estimates.length ? `<div class="list">${d.recent_estimates.map((x) => `<a class="row-card" href="#/estimates/${x.id}"><div class="grow"><div class="t1">${esc(x.bill_name)}</div><div class="t2">${esc(x.number)} · ${fdate(x.estimate_date)} · ${esc(x.created_by_name || "")}</div></div><div class="amt">${inr0(x.grand_total)}<div>${badge(x.status)}</div></div></a>`).join("")}</div>` : emptyHTML("file", "No estimates yet", "", `<a class="btn btn-primary" href="#/estimates/new">${icon("plus")} New Estimate</a>`)}
    </div>
    ${canAll ? `<div class="card"><div class="card-head"><h3>Employee activity</h3><span class="muted small">selected dates</span></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Staff</th><th class="num">Customers</th><th class="num">Estimates</th><th class="num">Bills</th><th class="num">Sales</th></tr></thead>
      <tbody>${d.employees.map((u) => `<tr><td><b>${esc(u.full_name)}</b><div class="tiny muted">${u.is_active ? "Active" : "Inactive"}${u.last_login_at ? " · last login " + fdate(u.last_login_at) : ""}</div></td><td class="num">${u.customers}</td><td class="num">${u.estimates}</td><td class="num">${u.invoices}</td><td class="num">${inr0(u.sales)}</td></tr>`).join("")}</tbody></table></div></div>` : ""}
  </div>`;
}
