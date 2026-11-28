// Choosing what a customer is looking for with pictures: product type → model → size (pop-up) → colour (pop-up).
// Used by the "New customer" form (last page) and by "New customer by voice".
import { api } from "./api.js";
import { icon } from "./icons.js";
import { categoryArt, colourBg, colourTa, COMMON_COLOURS, productArt, sizeArt, usualSizes } from "./productart.js";
import { esc, modal, scrollMode, store } from "./ui.js";

// ---------------------------------------------------------------- catalogue
export const catalog = () => store.catalog || { categories: [], products: [] };
export const categoryOf = (name) => catalog().categories.find((c) => c.name.toLowerCase() === String(name || "").toLowerCase());
export const productOf = (name) => catalog().products.find((p) => p.name.toLowerCase() === String(name || "").toLowerCase());
export async function loadCatalog() {
  if (!store.catalog) store.catalog = await api.get("/api/catalog");
  return store.catalog;
}

// ---------------------------------------------------------------- choices: { value, label, art | bg, ta }
// "Charges" (transport, loading, labour…) are added on the estimate itself, not something a customer asks for.
const isCharges = (c) => /^charges?$/i.test(String(c?.name || "").trim());
export const productCategories = () => catalog().categories.filter((c) => !isCharges(c));
export const productsForCustomers = () => {
  const ok = new Set(productCategories().map((c) => c.id));
  return catalog().products.filter((p) => ok.has(p.category_id));
};
export const categoryChoices = () => productCategories().map((c) => ({ value: c.name, label: c.name, ta: c.name_ta, art: categoryArt(c) }));
export const productChoices = (d) => {
  const cat = categoryOf(d.req_product_type);
  const { categories } = catalog();
  return productsForCustomers().filter((p) => !cat || p.category_id === cat.id)
    .map((p) => ({ value: p.name, label: p.name, ta: p.name_ta, art: productArt(p, categories.find((c) => c.id === p.category_id)),
      price: priceLabel(p), priceUnset: !p.price_set }));
};

// ---------------------------------------------------------------- prices from the Price List
const money = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
/** "/sq.ft", "/cu.ft", "/r.ft" or "/<unit>" */
export const perUnit = (p) => ({ sqft: "/sq.ft", cft: "/cu.ft", rft: "/r.ft" }[p.pricing_basis] || `/${p.unit}`);
/** The Price List rate of a product, or of one of its types: { price, min, max, set } (variant values override). */
export function rateOf(p, variantId = null) {
  const v = (p.variants || []).find((x) => x.id === variantId);
  const src = v ? v.effective : p;
  const price = src.price ?? null, min = src.min_price ?? null, max = src.max_price ?? null;
  const set = p.price_mode === "range" ? min != null && max != null : price != null;
  return { price, min, max, set };
}
/** Short price text: "₹210/sq.ft", "₹300 – ₹3,000/trip", "from ₹64/sq.ft" or "Price not set". */
export function priceLabel(p, variantId = null) {
  const u = perUnit(p);
  const one = (r) => (!r.set ? null : p.price_mode === "range" ? `${money(r.min)} – ${money(r.max)}` : money(r.price));
  if (variantId == null && (p.variants || []).length) {
    const vals = p.variants.map((v) => rateOf(p, v.id)).filter((r) => r.set).map((r) => (p.price_mode === "range" ? r.min : r.price));
    return vals.length ? `${p.variants.length > 1 ? "from " : ""}${money(Math.min(...vals))}${u}` : "Price not set";
  }
  const t = one(rateOf(p, variantId));
  return t ? t + u : "Price not set";
}
export const fmtNum = (n) => String(Number(n));
export const sizeChoices = (d) => {
  const p = productOf(d.req_product);
  const own = p?.options?.sizes || [];
  const list = own.length ? own : usualSizes(d.req_product || "", d.req_product_type || "");
  return list.map(([a, b]) => ({ value: `${fmtNum(a)} x ${fmtNum(b)} ft`, label: `${fmtNum(a)} × ${fmtNum(b)} ft`, ta: `${fmtNum(a)} × ${fmtNum(b)} அடி`, art: sizeArt(a, b) }));
};
export const colourChoices = (d) => {
  const o = productOf(d.req_product)?.options || {};
  const names = [...new Set([...(o.Colour || []), ...(o.Finish || []), ...COMMON_COLOURS].map((n) => n.trim()))]
    .filter((n) => colourBg(n))
    .filter((n, k, all) => all.findIndex((x) => colourBg(x) === colourBg(n)) === k); // "Woodgrain" and "Wood finish" look the same
  return names.map((n) => ({ value: n, label: n, ta: colourTa(n), bg: colourBg(n) }));
};

/** A grid of picture tiles. */
export function pickerHTML(kind, choices, val) {
  if (!choices.length) return "";
  const vals = (Array.isArray(val) ? val : [val]).map((v) => String(v ?? "").toLowerCase());
  const on = (c) => vals.includes(String(c.value).toLowerCase());
  return `<div class="pick-grid ${kind === "colour" ? "pick-colours" : kind === "plain" ? "pick-plain" : ""}" role="group" aria-label="Tap to choose">${choices.map((c) => `
    <button type="button" class="pick" data-choice="${esc(c.value)}" aria-pressed="${on(c)}" aria-label="${esc(c.label)}">
      ${c.art || c.bg ? `<span class="pick-img"${c.bg ? ` style="background:${esc(c.bg)}"` : ""}>${c.art || ""}</span>` : ""}
      <span class="pick-label">${esc(c.label)}</span>${c.ta ? `<span class="pick-ta" lang="ta">${esc(c.ta)}</span>` : ""}
      ${c.price ? `<span class="pick-price ${c.priceUnset ? "unset" : ""}">${esc(c.price)}</span>` : ""}
      <span class="pick-tick" aria-hidden="true">${icon("check")}</span>
    </button>`).join("")}</div>`;
}

/** Length × width boxes for a size that is not in the pictures. */
export function customSizeHTML(val) {
  const m = String(val || "").match(/^([\d.]+)\s*x\s*([\d.]+)\s*(ft|in|mm|cm)?$/i);
  const unit = (m && m[3]) || "ft";
  return `<div class="size-own">
      <div class="size-own-title">${icon("edit")} Other size <small class="ta muted" lang="ta">வேறு அளவு</small></div>
      <div class="size-own-row">
        <label class="size-own-box"><span>Length <small lang="ta">நீளம்</small></span><input class="input" data-len inputmode="decimal" autocomplete="off" value="${esc(m ? m[1] : "")}" placeholder="8"></label>
        <span class="size-own-x" aria-hidden="true">×</span>
        <label class="size-own-box"><span>Width <small lang="ta">அகலம்</small></span><input class="input" data-wid inputmode="decimal" autocomplete="off" value="${esc(m ? m[2] : "")}" placeholder="4"></label>
        <label class="size-own-box"><span>Unit <small lang="ta">அலகு</small></span><select class="input" data-unit>
          ${[["ft", "Feet"], ["in", "Inches"], ["mm", "mm"], ["cm", "cm"]].map(([v, l]) => `<option value="${v}" ${v === unit ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <button type="button" class="btn btn-primary" data-own-size>${icon("check")} Use this size</button>
      </div>
      <div class="field-error" data-own-err hidden></div>
    </div>`;
}

/** Reads the "Other size" boxes: { value: "7.5 x 3 ft" } or { error }. Shows the error under the boxes. */
export function readCustomSize(root) {
  const num = (sel) => { const v = root.querySelector(sel).value.trim().replace(",", "."); return /^\d+(\.\d+)?$/.test(v) && Number(v) > 0 ? fmtNum(v) : null; };
  const len = num("[data-len]"), wid = num("[data-wid]"), unit = root.querySelector("[data-unit]").value;
  const err = root.querySelector("[data-own-err]");
  if (!len || !wid) { err.textContent = "Enter the length and the width as numbers"; err.hidden = false; return { error: err.textContent }; }
  err.hidden = true;
  return { value: `${len} x ${wid} ${unit}` };
}
/** Enter in the length/width boxes presses "Use this size". */
export function bindCustomSizeEnter(root) {
  root.querySelectorAll("[data-len],[data-wid]").forEach((el) => el.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); root.querySelector("[data-own-size]").click(); }
  }));
}

// ---------------------------------------------------------------- pop-ups
const markChosen = (root, btn) => root.querySelectorAll(".pick").forEach((x) => x.setAttribute("aria-pressed", String(x === btn)));

/** Size pop-up. Resolves to the size, "" when skipped, or undefined when closed. */
export function chooseSize(d) {
  return new Promise((resolve) => {
    const choices = sizeChoices(d);
    const m = modal({
      title: `${icon("package")} Choose the size <small class="ta" lang="ta" style="display:inline">அளவு</small>`, size: "wide",
      body: `<div class="req-popup-for" tabindex="-1" autofocus>${esc(d.req_product)}</div>
        ${choices.length ? `<p class="muted" style="margin:6px 0 0">Tap a size, or enter another size below.</p>${pickerHTML("size", choices, d.req_size)}` : `<p class="muted" style="margin:6px 0 0">Enter the size.</p>`}
        ${customSizeHTML(d.req_size)}`,
      foot: `<button class="btn" data-skip>Skip size</button>`,
      onClose: (r) => resolve(r),
    });
    m.el.querySelectorAll(".pick").forEach((b) => b.addEventListener("click", () => { markChosen(m.el, b); setTimeout(() => m.close(b.dataset.choice), 180); }));
    m.el.querySelector("[data-own-size]").addEventListener("click", () => { const r = readCustomSize(m.el); if (r.value) m.close(r.value); });
    bindCustomSizeEnter(m.el);
    m.el.querySelector("[data-skip]").addEventListener("click", () => m.close(""));
  });
}

/** Colour pop-up. Resolves to the colour, "" when skipped, or undefined when closed. */
export function chooseColour(d) {
  return new Promise((resolve) => {
    const choices = colourChoices(d);
    const known = choices.some((c) => c.value.toLowerCase() === String(d.req_colour || "").toLowerCase());
    const m = modal({
      title: `${icon("package")} Choose the colour <small class="ta" lang="ta" style="display:inline">நிறம்</small>`, size: "wide",
      body: `<div class="req-popup-for" tabindex="-1" autofocus>${esc(d.req_product)}${d.req_size ? ` · ${esc(d.req_size)}` : ""}</div>
        <p class="muted" style="margin:6px 0 0">Tap a colour.</p>
        ${pickerHTML("colour", choices, d.req_colour)}
        <div class="size-own">
          <div class="size-own-title">${icon("edit")} Other colour <small class="ta muted" lang="ta">வேறு நிறம்</small></div>
          <div class="req-other-row"><input class="input" data-own-colour autocomplete="off" maxlength="60" placeholder="Type the colour name" value="${known ? "" : esc(d.req_colour || "")}">
          <button type="button" class="btn btn-primary" data-use-colour>${icon("check")} Use this colour</button></div>
          <div class="field-error" data-own-err hidden></div>
        </div>`,
      foot: `<button class="btn" data-skip>Skip colour</button>`,
      onClose: (r) => resolve(r),
    });
    m.el.querySelectorAll(".pick").forEach((b) => b.addEventListener("click", () => { markChosen(m.el, b); setTimeout(() => m.close(b.dataset.choice), 180); }));
    const own = m.el.querySelector("[data-own-colour]");
    const useOwn = () => {
      const v = own.value.replace(/\s+/g, " ").trim();
      const err = m.el.querySelector("[data-own-err]");
      if (!v) { err.textContent = "Type a colour, or tap one above"; err.hidden = false; return; }
      m.close(v.replace(/(^|\s)\p{Ll}/gu, (x) => x.toUpperCase()));
    };
    m.el.querySelector("[data-use-colour]").addEventListener("click", useOwn);
    own.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); useOwn(); } });
    m.el.querySelector("[data-skip]").addEventListener("click", () => m.close(""));
  });
}

/** "Another product?" pop-up after a product's size and colour. Resolves "yes", "no", or undefined when closed. */
export function askAnother(x, count) {
  return new Promise((resolve) => {
    const p = productOf(x.req_product);
    const cats = catalog().categories;
    const art = p ? productArt(p, cats.find((c) => c.id === p.category_id)) : categoryArt(categoryOf(x.req_product_type) || { name: x.req_product_type });
    const m = modal({
      title: `${icon("check")} Product added <small class="ta" lang="ta" style="display:inline">சேர்க்கப்பட்டது</small>`, size: "narrow",
      body: `<div class="req-chosen req-added">
          <div class="req-chosen-img">${art}</div>
          <div class="req-chosen-info">
            <div class="req-chosen-name"><span class="req-item-no">${count}</span>${esc(x.req_product || x.req_product_type)}</div>
            <div class="req-chosen-row"><span class="muted">Size</span><b>${esc(x.req_size || "—")}</b><span></span></div>
            <div class="req-chosen-row"><span class="muted">Colour</span><b class="req-colour-val">${colourBg(x.req_colour) ? `<span class="req-dot" style="background:${esc(colourBg(x.req_colour))}"></span>` : ""}${esc(x.req_colour || "—")}</b><span></span></div>
          </div></div>
        <h3 class="req-another-q">Does the customer need another product?</h3>
        <div class="ta muted" lang="ta">வேறு பொருள் வேண்டுமா?</div>`,
      foot: `<button class="btn btn-lg" data-no>${icon("x")} No, that's all</button><button class="btn btn-primary btn-lg" data-yes autofocus>${icon("plus")} Yes, add another</button>`,
      onClose: (r) => resolve(r),
    });
    m.el.querySelector("[data-yes]").addEventListener("click", () => m.close("yes"));
    m.el.querySelector("[data-no]").addEventListener("click", () => m.close("no"));
  });
}

// ---------------------------------------------------------------- the form's requirement page (several products)
const KEYS = ["req_product_type", "req_product", "req_size", "req_colour"];
let nextReqId = 1;

/** Every product a customer asked for: from req_items (JSON list), or the single req_* fields of older records. */
export function requirementItems(c = {}) {
  let list = c.req_items;
  if (typeof list === "string") { try { list = JSON.parse(list || "[]"); } catch { list = []; } }
  if (!Array.isArray(list)) list = [];
  list = list.filter((x) => x && (x.req_product || x.req_product_type));
  if (!list.length && (c.req_product || c.req_product_type)) list = [c];
  return list.map((x) => Object.fromEntries(KEYS.map((k) => [k, String(x[k] ?? "")])));
}

/** Hidden inputs (so the form saves them) plus a box the picker draws into. */
export function requirementHTML(c = {}) {
  const items = requirementItems(c);
  const first = items[0] || {};
  return `<div class="req-picker" data-req-picker>
    ${KEYS.map((k) => `<input type="hidden" name="${k}" value="${esc(first[k] || "")}">`).join("")}
    <input type="hidden" name="req_items" value="${esc(JSON.stringify(items))}">
    <div data-req-view><div class="page-loading" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div></div></div>
  </div>`;
}

/**
 * Wires the requirement page: tap a type, then one or more models (each asks its size and colour in pop-ups).
 * The chosen products are listed with Change / Remove. From outside: box._items(), box._setItems(list), box._refresh().
 */
export function bindRequirementPicker(root) {
  const box = root.querySelector("[data-req-picker]");
  if (!box) return;
  const view = box.querySelector("[data-req-view]");
  const input = (k) => box.querySelector(`input[name="${k}"]`);
  const withId = (x) => ({ ...Object.fromEntries(KEYS.map((k) => [k, String(x[k] ?? "")])), _id: x._id || `r${nextReqId++}` });
  let items = requirementItems({ req_items: input("req_items").value }).map(withId);
  let type = items.length ? items[items.length - 1].req_product_type : "";

  /** Keeps the hidden inputs (what the form saves) in step: the list, and the first product in the single fields. */
  function write() {
    const plain = items.map((x) => Object.fromEntries(KEYS.map((k) => [k, x[k] || ""])));
    input("req_items").value = JSON.stringify(plain);
    KEYS.forEach((k) => { input(k).value = plain[0]?.[k] || ""; });
    box.dispatchEvent(new CustomEvent("req-change", { bubbles: true }));
  }

  function cardHTML(x, n) {
    const p = productOf(x.req_product);
    const cats = catalog().categories;
    const art = p ? productArt(p, cats.find((c) => c.id === p.category_id)) : categoryArt(categoryOf(x.req_product_type) || { name: x.req_product_type });
    return `<div class="req-chosen" data-item="${esc(x._id)}">
      <div class="req-chosen-img">${art}</div>
      <div class="req-chosen-info">
        <div class="req-chosen-name"><span class="req-item-no">${n}</span>${esc(x.req_product || x.req_product_type)}</div>
        ${x.req_product_type && x.req_product ? `<div class="muted small">${esc(x.req_product_type)}${p ? ` · ${esc(priceLabel(p))}` : ""}</div>` : ""}
        <div class="req-chosen-row"><span class="muted">Size</span><b>${esc(x.req_size || "—")}</b>
          <button type="button" class="btn btn-sm ${x.req_size ? "" : "btn-primary"}" data-change-size>${icon(x.req_size ? "edit" : "plus")} ${x.req_size ? "Change" : "Choose size"}</button></div>
        <div class="req-chosen-row"><span class="muted">Colour</span><b class="req-colour-val">${colourBg(x.req_colour) ? `<span class="req-dot" style="background:${esc(colourBg(x.req_colour))}"></span>` : ""}${esc(x.req_colour || "—")}</b>
          <button type="button" class="btn btn-sm ${x.req_colour ? "" : "btn-primary"}" data-change-colour>${icon(x.req_colour ? "edit" : "plus")} ${x.req_colour ? "Change" : "Choose colour"}</button></div>
        <div class="req-card-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-again>${icon("copy")} Add again (another size)</button>
          <button type="button" class="btn btn-ghost btn-sm req-clear" data-remove>${icon("x")} Remove</button>
        </div>
      </div></div>`;
  }

  function render({ scrollTo = "" } = {}) {
    const models = type ? productChoices({ req_product_type: type }) : [];
    const chosenNames = items.map((x) => x.req_product).filter(Boolean);
    view.innerHTML = `
      <div class="req-head"><span class="req-num">1</span><span>Type of product <small class="ta muted" lang="ta">பொருள் வகை</small></span></div>
      <div data-grid="type">${pickerHTML("art", categoryChoices(), type)}</div>
      ${type ? `
        <div class="req-head" data-models-head><span class="req-num">2</span><span>Choose the models <small class="ta muted" lang="ta">மாடல்கள்</small></span></div>
        <div class="req-multi-hint">${icon("check")}<span><b>Tap every model the customer wants</b> — each tap adds a tick. Tap again to remove. You can also choose another type above and tick more.
          <small class="ta" lang="ta">வேண்டிய எல்லா மாடல்களையும் தொடுங்கள்.</small></span></div>
        <div data-grid="product">${pickerHTML("art", models, chosenNames)}</div>
        <div class="size-own">
          <div class="size-own-title">${icon("edit")} Not in the pictures? <small class="ta muted" lang="ta">படத்தில் இல்லையா?</small></div>
          <div class="req-other-row"><input class="input" data-own-product autocomplete="off" maxlength="120" placeholder="Type the product name">
          <button type="button" class="btn btn-primary" data-use-product>${icon("plus")} Add</button></div>
          <div class="field-error" data-own-err hidden></div>
        </div>` : ""}
      ${items.length ? `
        <button type="button" class="req-count-bar" data-goto-chosen>${icon("check")}<span><b>${items.length} product${items.length === 1 ? "" : "s"} chosen</b>
          — set size and colour below</span>${icon("right")}</button>
        <div class="req-head" data-chosen-head><span class="req-num">${icon("check")}</span><span>Chosen products (${items.length})
          <small class="ta muted" lang="ta">தேர்ந்தெடுத்தவை</small></span></div>
        <div class="req-list">${items.map((x, k) => cardHTML(x, k + 1)).join("")}</div>
        <div class="small muted req-more-hint">${icon("plus")} To add more products, tick more models above (or choose another type first).</div>` : ""}`;
    if (scrollTo) view.querySelector(scrollTo)?.scrollIntoView({ block: "start", behavior: scrollMode() });
  }

  /** Adds a product to the list, then asks its size, its colour and "another product?" in pop-ups. */
  function addProduct(name) {
    const p = productOf(name);
    const cat = p ? catalog().categories.find((c) => c.id === p.category_id) : null;
    const x = withId({ req_product_type: cat?.name || type, req_product: name, req_size: "", req_colour: "" });
    items.push(x);
    write();
    render();
    askDetails(x);
  }
  let asking = false;
  /** Size pop-up → colour pop-up → "Another product?" pop-up. ✕ on a pop-up stops there (the card's buttons still work). */
  async function askDetails(x) {
    if (asking) return;
    asking = true;
    try {
      if (sizeChoices(x).length) {
        const size = await chooseSize(x);
        if (size === undefined) return;
        x.req_size = size; write(); render();
      }
      const colour = await chooseColour(x);
      if (colour === undefined) return;
      x.req_colour = colour; write(); render();
      const more = await askAnother(x, items.length);
      if (more === "yes") view.querySelector("[data-grid='type']")?.scrollIntoView({ block: "start", behavior: scrollMode() });
      else if (more === "no") doneChoosing();
    } finally { asking = false; }
  }
  /** "No more products": on to the next page of the form (the estimate), or to its Save button. */
  function doneChoosing() {
    const form = box.closest("form") || box.closest(".modal") || document;
    const next = form.querySelector("[data-next]");
    if (next && !next.hidden) { next.click(); return; }
    const save = form.querySelector("[data-save]:not([hidden])");
    if (save) { save.scrollIntoView({ block: "center", behavior: scrollMode() }); save.focus({ preventScroll: true }); }
  }
  /** A tap on a model picture: tick it (add) — or, if it is already ticked, untick it (remove its last entry). */
  function toggleModel(name) {
    const idx = items.map((x) => String(x.req_product).toLowerCase()).lastIndexOf(String(name).toLowerCase());
    if (idx >= 0) { items.splice(idx, 1); write(); render(); }
    else addProduct(name);
  }

  view.addEventListener("click", async (e) => {
    const tile = e.target.closest(".pick");
    if (tile) {
      const grid = tile.closest("[data-grid]")?.dataset.grid;
      if (grid === "type") { type = tile.dataset.choice; render({ scrollTo: "[data-models-head]" }); }
      else if (grid === "product") toggleModel(tile.dataset.choice);
      return;
    }
    if (e.target.closest("[data-use-product]")) {
      const v = view.querySelector("[data-own-product]").value.replace(/\s+/g, " ").trim();
      if (!v) { const err = view.querySelector("[data-own-err]"); err.textContent = "Type the product name, or tap a picture"; err.hidden = false; return; }
      addProduct(v);
      return;
    }
    if (e.target.closest("[data-goto-chosen]")) { view.querySelector("[data-chosen-head]")?.scrollIntoView({ block: "start", behavior: scrollMode() }); return; }
    const card = e.target.closest("[data-item]");
    const x = card && items.find((it) => it._id === card.dataset.item);
    if (!x) return;
    if (e.target.closest("[data-change-size]")) {
      const size = await chooseSize(x);
      if (size !== undefined) { x.req_size = size; write(); render(); }
    } else if (e.target.closest("[data-change-colour]")) {
      const colour = await chooseColour(x);
      if (colour !== undefined) { x.req_colour = colour; write(); render(); }
    } else if (e.target.closest("[data-again]")) { // the same model once more (e.g. in another size)
      const k = items.indexOf(x);
      const copy = withId({ ...x, _id: "", req_size: "", req_colour: "" });
      items.splice(k + 1, 0, copy);
      write();
      render();
      askDetails(copy);
    } else if (e.target.closest("[data-remove]")) {
      items = items.filter((it) => it !== x);
      write();
      render();
    }
  });
  view.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("[data-own-product]")) { e.preventDefault(); view.querySelector("[data-use-product]").click(); }
  });

  box._items = () => items.map((x) => ({ ...x }));
  box._setItems = (list) => {
    items = requirementItems({ req_items: list }).map(withId);
    if (items.length) type = items[items.length - 1].req_product_type;
    write();
    render();
    return box._items();
  };
  box._refresh = () => { // the hidden values were filled in from outside (e.g. an existing customer)
    items = requirementItems({ req_items: input("req_items").value, ...Object.fromEntries(KEYS.map((k) => [k, input(k).value])) }).map(withId);
    if (items.length) type = items[items.length - 1].req_product_type;
    render();
  };
  loadCatalog().then(() => render()).catch(() => {
    view.innerHTML = `<div class="error-box">${icon("alert")} Could not load the product pictures. You can still save the customer.</div>`;
  });
}
