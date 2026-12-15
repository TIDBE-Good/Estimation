import { api } from "../api.js";
import { icon } from "../icons.js";
import { loadCatalog } from "../app.js";
import { badge, busy, clearErrors, confirmDialog, emptyHTML, esc, field, formData, inr, modal, showError, toast } from "../ui.js";

const BASIS = [["unit", "Per piece / unit"], ["sqft", "Per sq.ft (L × W in feet)"], ["cft", "Per cu.ft (timber: L ft × W in × T in ÷ 144)"], ["rft", "Per running ft (length)"]];
const BL = { unit: "", sqft: "/sq.ft", cft: "/cu.ft", rft: "/r.ft" };

export async function render(ctx) {
  if (ctx.mode === "categories") return renderCategories(ctx);
  if (ctx.mode === "form") return renderForm(ctx);
  return renderList(ctx);
}

async function renderList(ctx) {
  const { root, query } = ctx;
  const cat = await loadCatalog(true).then(() => api.get("/api/catalog?all=1"));
  ctx.setActions(`<a class="btn btn-primary" href="#/admin/products/0">${icon("plus")} <span class="desktop-only">Add product</span></a>`);
  let catId = Number(query.cat || 0);
  root.innerHTML = `
    <div class="info-box" style="margin-bottom:14px">${icon("info")} Only the admin can change products and prices. Every change is saved in the audit log.</div>
    <div class="searchbox">${icon("search")}<input class="input" type="search" data-q placeholder="Search products or model number…" aria-label="Search products"></div>
    <div class="chips" style="margin:12px 0" data-cats><button class="chip sm ${!catId ? "on" : ""}" data-c="0">All</button>${cat.categories.map((c) => `<button class="chip sm ${catId === c.id ? "on" : ""}" data-c="${c.id}">${esc(c.name)}${c.is_active ? "" : " (off)"}</button>`).join("")}</div>
    <div data-list></div>`;
  const C = Object.fromEntries(cat.categories.map((c) => [c.id, c]));
  const draw = () => {
    const q = root.querySelector("[data-q]").value.trim().toLowerCase();
    const list = cat.products.filter((p) => (!catId || p.category_id === catId) && (!q || `${p.name} ${p.model_no || ""}`.toLowerCase().includes(q)));
    const box = root.querySelector("[data-list]");
    if (!list.length) { box.innerHTML = emptyHTML("package", "No products", "", `<a class="btn btn-primary" href="#/admin/products/0">${icon("plus")} Add product</a>`); return; }
    box.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>Product</th><th>Model No.</th><th>Category</th><th>Pricing</th><th class="num">Price</th><th class="num">GST</th><th>HSN</th><th>Status</th></tr></thead><tbody>
      ${list.map((p) => `<tr class="click" data-id="${p.id}"><td><b>${esc(p.name)}</b><div class="tiny muted">${esc(p.name_ta || "")}${p.variants.length ? ` · ${p.variants.length} options` : ""}</div></td>
        <td class="nowrap">${p.model_no ? `<b>${esc(p.model_no)}</b>` : `<span class="muted">-</span>`}</td>
        <td>${esc(C[p.category_id]?.name)}<div class="tiny muted">${esc(p.subcategory || "")}</div></td><td>${p.price_mode === "fixed" ? "Fixed" : "Range"}<div class="tiny muted">${esc(BASIS.find((b) => b[0] === p.pricing_basis)?.[1].split(" (")[0])}</div></td>
        <td class="num">${!p.price_set ? badge("open", "Not set") : p.variants.length ? "per option" : p.price_mode === "fixed" ? inr(p.price) + BL[p.pricing_basis] : `${inr(p.min_price)}–${inr(p.max_price)}`}</td>
        <td class="num">${p.gst_rate}%</td><td>${esc(p.hsn || "-")}</td><td>${p.is_active ? badge("success", "Active") : badge("muted", "Hidden")}</td></tr>`).join("")}</tbody></table></div>`;
    box.querySelectorAll("[data-id]").forEach((tr) => tr.addEventListener("click", () => (location.hash = `#/admin/products/${tr.dataset.id}`)));
  };
  root.querySelector("[data-q]").addEventListener("input", draw);
  root.querySelectorAll("[data-c]").forEach((b) => b.addEventListener("click", () => {
    catId = Number(b.dataset.c);
    root.querySelectorAll("[data-c]").forEach((x) => x.classList.toggle("on", x === b));
    draw();
  }));
  draw();
}

async function renderForm(ctx) {
  const { root, params } = ctx;
  const [cat, meta] = await Promise.all([api.get("/api/catalog?all=1"), api.get("/api/admin/meta")]);
  const isNew = !params.id;
  // ?cat=<id> (e.g. from Product Designs → "Create new product") starts the new product in that category
  const startCat = cat.categories.find((c) => c.id === Number(ctx.query?.cat))?.id ?? cat.categories[0]?.id;
  const p = isNew ? { category_id: startCat, unit: "nos", pricing_basis: "unit", price_mode: "fixed", gst_rate: 18, is_active: 1, options: {}, variants: [] }
    : (await api.get(`/api/admin/products/${params.id}`)).product;
  ctx.setTitle(isNew ? "Add product" : `Edit: ${p.name}`);
  const sizes = (p.options.sizes || []).map(([a, b]) => `${a}x${b}`).join(", ");
  const optText = Object.entries(p.options).filter(([k]) => k !== "sizes").map(([k, v]) => `${k}: ${v.join(", ")}`).join("\n");
  root.innerHTML = `<form class="stack" novalidate>
    <div class="card"><h3 style="margin-bottom:14px">Product details</h3><div class="form-grid">
      ${field({ name: "name", label: "Product name", value: p.name, required: true })}
      ${field({ name: "name_ta", label: "Tamil name", value: p.name_ta })}
      ${field({ name: "model_no", label: "Model number", value: p.model_no, placeholder: "e.g. DX-101", hint: "Unique. Staff can say “model number DX 101” to the assistant.", attrs: 'style="text-transform:uppercase" autocomplete="off"' })}
      ${field({ name: "category_id", label: "Category", type: "select", value: p.category_id, options: cat.categories.map((c) => [c.id, c.name]) })}
      ${field({ name: "subcategory", label: "Group (e.g. Hardwood, Plywood, WPC)", value: p.subcategory })}
      ${field({ name: "description", label: "Description / features", value: p.description, type: "textarea", full: true })}
      ${field({ name: "keywords", label: "Search & voice words", value: p.keywords, full: true, hint: "Other names customers say, e.g. “bwp marine ply waterproof”" })}
    </div></div>
    <div class="card"><h3 style="margin-bottom:14px">${icon("rupee")} Pricing & GST</h3><div class="form-grid">
      ${field({ name: "pricing_basis", label: "How is it charged?", type: "select", value: p.pricing_basis, options: BASIS })}
      ${field({ name: "unit", label: "Counting unit", type: "select", value: p.unit, options: meta.units.includes(p.unit) ? meta.units : [p.unit, ...meta.units] })}
      ${field({ name: "price_mode", label: "Price rule", type: "select", value: p.price_mode, options: [["fixed", "Fixed price — staff cannot change"], ["range", "Price range — staff choose between min and max"]] })}
      ${field({ name: "price", label: "Price / default price (₹)", type: "number", value: p.price ?? "", inputmode: "decimal", hint: "Leave empty if each option below has its own price" })}
      ${field({ name: "min_price", label: "Minimum allowed (₹)", type: "number", value: p.min_price ?? "", inputmode: "decimal" })}
      ${field({ name: "max_price", label: "Maximum allowed (₹)", type: "number", value: p.max_price ?? "", inputmode: "decimal" })}
      ${field({ name: "gst_rate", label: "GST rate (%)", type: "select", value: p.gst_rate, options: meta.gst_rates.map((r) => [r, r + "%"]) })}
      ${field({ name: "hsn", label: "HSN / SAC code", value: p.hsn, inputmode: "numeric" })}
    </div></div>
    <div class="card"><div class="card-head"><h3>Options with their own price (thickness, type…)</h3><button type="button" class="btn btn-sm" data-addv>${icon("plus")} Add option</button></div>
      <div class="hint" style="margin-bottom:10px">Example: 6 mm, 12 mm, 18 mm. Empty price = uses the product price above.</div>
      <div data-vars class="list"></div></div>
    <div class="card"><h3 style="margin-bottom:14px">Choices shown to staff</h3><div class="form-grid">
      ${field({ name: "sizes", label: "Standard sizes in feet (L x W)", value: sizes, full: true, placeholder: "8x4, 7x4, 7x3", hint: "Only for per sq.ft products" })}
      ${field({ name: "opts", label: "Specification choices (one per line: Name: value, value)", value: optText, type: "textarea", full: true, placeholder: "Finish: Matt, Gloss\nBrand: Centuryply, Greenply" })}
      <label class="check"><input type="checkbox" name="is_active" ${p.is_active ? "checked" : ""}> Available for sale (show to staff)</label>
    </div></div>
    <div class="btn-row end">
      ${!isNew ? `<button type="button" class="btn btn-danger" data-del>${icon("trash")} ${p.used ? "Hide product" : "Delete product"}</button>` : ""}
      <a class="btn" href="#/admin/products">Cancel</a><button class="btn btn-primary btn-lg" type="submit">${icon("check")} Save product</button></div>
  </form>`;
  const vbox = root.querySelector("[data-vars]");
  const addVar = (v = {}) => {
    const row = document.createElement("div");
    row.className = "row-card"; row.style.cursor = "default"; row.style.flexWrap = "wrap";
    row.dataset.vid = v.id || "";
    row.innerHTML = `<input class="input" style="flex:2;min-width:140px" data-k="name" placeholder="Option name" value="${esc(v.name || "")}">
      <input class="input" style="flex:1;min-width:90px" data-k="price" type="number" step="any" placeholder="Price ₹" value="${v.price ?? ""}">
      <input class="input" style="flex:1;min-width:90px" data-k="min_price" type="number" step="any" placeholder="Min ₹" value="${v.min_price ?? ""}">
      <input class="input" style="flex:1;min-width:90px" data-k="max_price" type="number" step="any" placeholder="Max ₹" value="${v.max_price ?? ""}">
      <label class="check small"><input type="checkbox" data-k="is_active" ${v.is_active === 0 ? "" : "checked"}> On</label>
      <button type="button" class="btn btn-sm btn-danger" aria-label="Remove option">${icon("trash")}</button>`;
    row.querySelector("button").addEventListener("click", () => row.remove());
    vbox.appendChild(row);
  };
  p.variants.forEach(addVar);
  root.querySelector("[data-addv]").addEventListener("click", () => addVar());
  const form = root.querySelector("form");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    busy(form.querySelector("[type=submit]"), async () => {
      clearErrors(form);
      const d = formData(form);
      const options = {};
      const sz = d.sizes.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
      if (sz.length) options.sizes = sz.map((s) => s.toLowerCase().split(/\s*[x×*]\s*/).map(Number));
      if (options.sizes?.some((s) => s.length !== 2 || s.some((n) => !(n > 0)))) { showError(form, { field: "sizes", message: "Write sizes like 8x4, 7x3" }); return; }
      d.opts.split("\n").forEach((line) => { const [k, ...rest] = line.split(":"); if (k.trim() && rest.length) options[k.trim()] = rest.join(":").split(",").map((x) => x.trim()).filter(Boolean); });
      const variants = [...vbox.children].map((row) => {
        const g = (k) => row.querySelector(`[data-k=${k}]`);
        return { id: row.dataset.vid ? Number(row.dataset.vid) : undefined, name: g("name").value.trim(), price: g("price").value, min_price: g("min_price").value, max_price: g("max_price").value, is_active: g("is_active").checked };
      }).filter((v) => v.name);
      const body = { ...d, options, variants };
      delete body.sizes; delete body.opts;
      try {
        const r = isNew ? await api.post("/api/admin/products", body) : await api.put(`/api/admin/products/${params.id}`, body);
        toast("Product saved", "ok");
        await loadCatalog(true);
        location.hash = isNew && ctx.query?.from === "designs" ? "#/admin/designs" : isNew ? `#/admin/products/${r.product.id}` : "#/admin/products";
        if (!isNew) return;
      } catch (err) { showError(form, err); }
    });
  });
  root.querySelector("[data-del]")?.addEventListener("click", async () => {
    if (!(await confirmDialog({ title: p.used ? "Hide this product?" : "Delete this product?", message: p.used ? "It is used in old bills, so it will be hidden (not deleted)." : "This product was never used and will be removed.", ok: p.used ? "Hide" : "Delete", danger: true }))) return;
    try { await api.del(`/api/admin/products/${p.id}`); toast("Done", "ok"); await loadCatalog(true); location.hash = "#/admin/products"; } catch (err) { showError(root, err); }
  });
}

async function renderCategories(ctx) {
  const { root } = ctx;
  const [cat, meta] = await Promise.all([api.get("/api/catalog?all=1"), api.get("/api/admin/meta")]);
  ctx.setActions(`<button class="btn btn-primary" data-new>${icon("plus")} <span class="desktop-only">Add category</span></button>`).querySelector("[data-new]").addEventListener("click", () => edit({ kind: "goods", icon: "box", is_active: 1, sort_order: cat.categories.length }));
  const count = (id) => cat.products.filter((p) => p.category_id === id).length;
  root.innerHTML = `<div class="cat-tiles">${cat.categories.map((c) => `<button class="cat-tile" data-id="${c.id}">${icon(c.icon)}<span>${esc(c.name)}<small class="ta" lang="ta">${esc(c.name_ta || "")}</small></span>
    <span class="small muted">${count(c.id)} products · ${c.kind === "service" ? "services" : "goods"} ${c.is_active ? "" : badge("muted", "hidden")}</span></button>`).join("")}</div>`;
  root.querySelectorAll("[data-id]").forEach((b) => b.addEventListener("click", () => edit(cat.categories.find((c) => c.id === Number(b.dataset.id)))));
  function edit(c) {
    const m = modal({
      title: c.id ? `Edit ${esc(c.name)}` : "Add category", size: "narrow",
      body: `<form class="stack" novalidate>${field({ name: "name", label: "Name", value: c.name, required: true })}${field({ name: "name_ta", label: "Tamil name", value: c.name_ta })}
        ${field({ name: "kind", label: "Type", type: "select", value: c.kind, options: [["goods", "Goods (materials)"], ["service", "Services / charges"]] })}
        <div class="field"><label>Icon</label><div class="chips" data-icons>${meta.icons.map((i) => `<button type="button" class="chip ${c.icon === i ? "on" : ""}" data-i="${i}" aria-label="${i}">${icon(i)}</button>`).join("")}</div><input type="hidden" name="icon" value="${esc(c.icon)}"></div>
        ${field({ name: "sort_order", label: "Order", type: "number", value: c.sort_order ?? 0 })}
        <label class="check"><input type="checkbox" name="is_active" ${c.is_active ? "checked" : ""}> Show to staff</label></form>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-ok>${icon("check")} Save</button>`,
    });
    const form = m.el.querySelector("form");
    form.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", () => { form.querySelector("[name=icon]").value = b.dataset.i; form.querySelectorAll("[data-i]").forEach((x) => x.classList.toggle("on", x === b)); }));
    m.el.querySelector("[data-ok]").addEventListener("click", (e) => busy(e.currentTarget, async () => {
      try {
        const d = formData(form);
        c.id ? await api.put(`/api/admin/categories/${c.id}`, d) : await api.post("/api/admin/categories", d);
        m.close(); toast("Category saved", "ok"); await loadCatalog(true); renderCategories(ctx);
      } catch (err) { showError(form, err); }
    }));
  }
}
