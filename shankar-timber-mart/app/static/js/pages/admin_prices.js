// Bulk price list editor (admin only).
import { api } from "../api.js";
import { icon } from "../icons.js";
import { loadCatalog } from "../app.js";
import { busy, confirmDialog, debounce, esc, showError, toast } from "../ui.js";

const BL = { unit: "per unit", sqft: "per sq.ft", cft: "per cu.ft", rft: "per r.ft" };

export async function render(ctx) {
  const { root } = ctx;
  const [d, meta] = await Promise.all([api.get("/api/admin/price-list"), api.get("/api/admin/meta")]);
  const cats = [...new Set(d.products.map((p) => p.category))];
  let dirty = false;
  ctx.onLeave(async () => !dirty || !!(await confirmDialog({ title: "Leave without saving prices?", message: "Price changes on this page are not saved yet.", ok: "Leave", danger: true })));
  root.innerHTML = `
    <div class="info-box" style="margin-bottom:12px">${icon("info")}<div><b>Fixed</b>: staff always use this price. <b>Range</b>: staff can quote between Min and Max (Price = default). Prices are <b>before GST</b>. Every change is recorded in the audit log.</div></div>
    <div class="filters">
      <div class="field"><label for="pl-cat">Category</label><select class="input" id="pl-cat" data-cat><option value="">All</option>${cats.map((c) => `<option>${esc(c)}</option>`).join("")}</select></div>
      <div class="field"><label for="pl-q">Search</label><input class="input" id="pl-q" data-q type="search" placeholder="Product name"></div>
      <label class="check"><input type="checkbox" data-unset> Only “price not set”</label>
    </div>
    <div class="table-wrap"><table class="table price-table" data-table><thead><tr><th>Product / option</th><th>Rule</th><th class="num">Price ₹</th><th class="num">Min ₹</th><th class="num">Max ₹</th><th class="num">GST</th></tr></thead><tbody></tbody></table></div>
    <div class="sticky-bar"><div class="total"><span data-count>No changes</span><small>Prices exclude GST</small></div><button class="btn btn-primary btn-lg" data-save disabled>${icon("check")} Save all prices</button></div>`;
  if (!root.isConnected) return; // the person already moved to another page while this one was loading
  document.body.classList.add("has-sticky");
  const tbody = root.querySelector("tbody");
  const changed = new Set();
  const inp = (val, attrs) => `<input class="input" type="number" step="any" min="0" inputmode="decimal" style="max-width:120px;text-align:right" value="${val ?? ""}" ${attrs}>`;
  const draw = () => {
    const c = root.querySelector("[data-cat]").value, q = root.querySelector("[data-q]").value.trim().toLowerCase(), unset = root.querySelector("[data-unset]").checked;
    const rows = d.products.filter((p) => (!c || p.category === c) && (!q || p.name.toLowerCase().includes(q)) &&
      (!unset || (p.variants.length ? p.variants.some((v) => v.price == null && p.price == null) : p.price == null && p.max_price == null)));
    tbody.innerHTML = rows.map((p) => `
      <tr data-p="${p.id}" style="${p.is_active ? "" : "opacity:.55"}"><td><b>${esc(p.name)}</b><div class="tiny muted">${esc(p.category)} · ${BL[p.pricing_basis]}${p.variants.length ? " · default for options" : ""}</div></td>
        <td data-label="Rule"><select class="input" data-f="price_mode" style="min-width:110px"><option value="fixed" ${p.price_mode === "fixed" ? "selected" : ""}>Fixed</option><option value="range" ${p.price_mode === "range" ? "selected" : ""}>Range</option></select></td>
        <td class="num" data-label="Price ₹">${inp(p.price, 'data-f="price"')}</td><td class="num" data-label="Min ₹">${inp(p.min_price, 'data-f="min_price"')}</td><td class="num" data-label="Max ₹">${inp(p.max_price, 'data-f="max_price"')}</td>
        <td class="num" data-label="GST"><select class="input" data-f="gst_rate">${meta.gst_rates.map((r) => `<option value="${r}" ${Number(p.gst_rate) === r ? "selected" : ""}>${r}%</option>`).join("")}</select></td></tr>
      ${p.variants.map((v) => `<tr data-p="${p.id}" data-v="${v.id}"><td style="padding-left:28px">↳ ${esc(v.name)}</td><td></td>
        <td class="num" data-label="Price ₹">${inp(v.price, 'data-f="price"')}</td><td class="num" data-label="Min ₹">${inp(v.min_price, 'data-f="min_price"')}</td><td class="num" data-label="Max ₹">${inp(v.max_price, 'data-f="max_price"')}</td><td></td></tr>`).join("")}`).join("")
      || `<tr><td colspan="6" class="center muted">Nothing to show</td></tr>`;
  };
  // one listener for the whole table (hundreds of boxes) instead of one per box: much lighter on phones
  tbody.addEventListener("input", (e) => {
    const el = e.target;
    if (!el.matches("input[data-f], select[data-f]")) return;
    {
      const tr = el.closest("tr");
      const p = d.products.find((x) => x.id === Number(tr.dataset.p));
      const target = tr.dataset.v ? p.variants.find((v) => v.id === Number(tr.dataset.v)) : p;
      const f = el.dataset.f;
      target[f] = f === "price_mode" ? el.value : el.value === "" ? null : Number(el.value);
      changed.add(p.id); dirty = true;
      root.querySelector("[data-count]").textContent = `${changed.size} product(s) changed`;
      root.querySelector("[data-save]").disabled = false;
    }
  });
  root.querySelectorAll("[data-cat],[data-unset]").forEach((el) => el.addEventListener("input", draw));
  root.querySelector("[data-q]").addEventListener("input", debounce(draw, 200)); // redraw after a short pause in typing
  draw();
  root.querySelector("[data-save]").addEventListener("click", (e) => busy(e.currentTarget, async () => {
    const products = d.products.filter((p) => changed.has(p.id)).map((p) => ({ product_id: p.id, price_mode: p.price_mode, price: p.price, min_price: p.min_price, max_price: p.max_price, gst_rate: p.gst_rate,
      variants: p.variants.map((v) => ({ id: v.id, price: v.price, min_price: v.min_price, max_price: v.max_price })) }));
    try {
      const r = await api.put("/api/admin/price-list", { products });
      changed.clear(); dirty = false;
      root.querySelector("[data-count]").textContent = "All saved";
      toast(`Prices saved (${r.changed} products)`, "ok");
      await loadCatalog(true);
    } catch (err) { showError(root, err); }
  }));
}
