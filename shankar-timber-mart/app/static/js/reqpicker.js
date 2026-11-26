// Choosing what a customer is looking for with pictures: product type → model → size (pop-up) → colour (pop-up).
// Used by the "New customer" form (last page) and by "New customer by voice".
import { api } from "./api.js";
import { icon } from "./icons.js";
import { categoryArt, colourBg, colourTa, COMMON_COLOURS, productArt, sizeArt, usualSizes } from "./productart.js";
import { esc, modal, store } from "./ui.js";

// ---------------------------------------------------------------- catalogue
export const catalog = () => store.catalog || { categories: [], products: [] };
export const categoryOf = (name) => catalog().categories.find((c) => c.name.toLowerCase() === String(name || "").toLowerCase());
export const productOf = (name) => catalog().products.find((p) => p.name.toLowerCase() === String(name || "").toLowerCase());
export async function loadCatalog() {
  if (!store.catalog) store.catalog = await api.get("/api/catalog");
  return store.catalog;
}

// ---------------------------------------------------------------- choices: { value, label, art | bg, ta }
export const categoryChoices = () => catalog().categories.map((c) => ({ value: c.name, label: c.name, ta: c.name_ta, art: categoryArt(c) }));
export const productChoices = (d) => {
  const cat = categoryOf(d.req_product_type);
  const { categories, products } = catalog();
  return products.filter((p) => !cat || p.category_id === cat.id)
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
  const on = (c) => String(val ?? "").toLowerCase() === String(c.value).toLowerCase();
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

// ---------------------------------------------------------------- the form's requirement page
const KEYS = ["req_product_type", "req_product", "req_size", "req_colour"];

/** Hidden inputs (so the form saves them) plus a box the picker draws into. */
export function requirementHTML(c = {}) {
  return `<div class="req-picker" data-req-picker>
    ${KEYS.map((k) => `<input type="hidden" name="${k}" value="${esc(c[k] || "")}">`).join("")}
    <div data-req-view><div class="page-loading" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div></div></div>
  </div>`;
}

/** Wires the requirement page: tap a type, then a model; the size and colour pop-ups follow. */
export function bindRequirementPicker(root) {
  const box = root.querySelector("[data-req-picker]");
  if (!box) return;
  const view = box.querySelector("[data-req-view]");
  const input = (k) => box.querySelector(`input[name="${k}"]`);
  const d = () => Object.fromEntries(KEYS.map((k) => [k, input(k).value]));
  const set = (vals) => Object.entries(vals).forEach(([k, v]) => { input(k).value = v ?? ""; });

  function render({ scrollTo = "" } = {}) {
    const v = d();
    const p = productOf(v.req_product);
    const cats = catalog().categories;
    const models = v.req_product_type ? productChoices(v) : [];
    view.innerHTML = `
      <div class="req-head"><span class="req-num">1</span><span>Type of product <small class="ta muted" lang="ta">பொருள் வகை</small></span></div>
      <div data-grid="type">${pickerHTML("art", categoryChoices(), v.req_product_type)}</div>
      ${v.req_product_type ? `
        <div class="req-head" data-models-head><span class="req-num">2</span><span>Choose the model <small class="ta muted" lang="ta">மாடல்</small></span></div>
        <div data-grid="product">${pickerHTML("art", models, v.req_product)}</div>
        <div class="size-own">
          <div class="size-own-title">${icon("edit")} Not in the pictures? <small class="ta muted" lang="ta">படத்தில் இல்லையா?</small></div>
          <div class="req-other-row"><input class="input" data-own-product autocomplete="off" maxlength="120" placeholder="Type the product name"
            value="${v.req_product && !models.some((m) => m.value === v.req_product) ? esc(v.req_product) : ""}">
          <button type="button" class="btn btn-primary" data-use-product>${icon("right")} Next</button></div>
          <div class="field-error" data-own-err hidden></div>
        </div>` : ""}
      ${v.req_product ? `
        <div class="req-head" data-chosen-head><span class="req-num">${icon("check")}</span><span>Chosen requirement <small class="ta muted" lang="ta">தேர்வு</small></span></div>
        <div class="req-chosen">
          <div class="req-chosen-img">${p ? productArt(p, cats.find((c) => c.id === p.category_id)) : categoryArt(categoryOf(v.req_product_type) || { name: v.req_product_type })}</div>
          <div class="req-chosen-info">
            <div class="req-chosen-name">${esc(v.req_product)}</div>
            ${v.req_product_type ? `<div class="muted small">${esc(v.req_product_type)}</div>` : ""}
            <div class="req-chosen-row"><span class="muted">Size</span><b>${esc(v.req_size || "—")}</b><button type="button" class="btn btn-sm" data-change-size>${icon("edit")} Change</button></div>
            <div class="req-chosen-row"><span class="muted">Colour</span><b class="req-colour-val">${colourBg(v.req_colour) ? `<span class="req-dot" style="background:${esc(colourBg(v.req_colour))}"></span>` : ""}${esc(v.req_colour || "—")}</b><button type="button" class="btn btn-sm" data-change-colour>${icon("edit")} Change</button></div>
            <button type="button" class="btn btn-ghost btn-sm req-clear" data-clear>${icon("x")} Remove requirement</button>
          </div>
        </div>` : ""}`;
    if (scrollTo) view.querySelector(scrollTo)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  async function sizeThenColour() {
    const size = await chooseSize(d());
    if (size === undefined) return render({ scrollTo: "[data-chosen-head]" }); // closed: keep what was there
    set({ req_size: size });
    render();
    const colour = await chooseColour(d());
    if (colour !== undefined) set({ req_colour: colour });
    render({ scrollTo: "[data-chosen-head]" });
  }
  function pickProduct(name) {
    const v = d();
    if (name !== v.req_product) set({ req_size: "", req_colour: "" }); // a different model: ask its size and colour afresh
    set({ req_product: name });
    render();
    sizeThenColour();
  }

  view.addEventListener("click", (e) => {
    const tile = e.target.closest(".pick");
    if (tile) {
      const grid = tile.closest("[data-grid]")?.dataset.grid;
      if (grid === "type") {
        if (tile.dataset.choice !== d().req_product_type) set({ req_product_type: tile.dataset.choice, req_product: "", req_size: "", req_colour: "" });
        render({ scrollTo: "[data-models-head]" });
      } else if (grid === "product") pickProduct(tile.dataset.choice);
      return;
    }
    if (e.target.closest("[data-use-product]")) {
      const v = view.querySelector("[data-own-product]").value.replace(/\s+/g, " ").trim();
      if (!v) { const err = view.querySelector("[data-own-err]"); err.textContent = "Type the product name, or tap a picture"; err.hidden = false; return; }
      pickProduct(v);
    } else if (e.target.closest("[data-change-size]")) sizeThenColour();
    else if (e.target.closest("[data-change-colour]")) chooseColour(d()).then((c) => { if (c !== undefined) { set({ req_colour: c }); render(); } });
    else if (e.target.closest("[data-clear]")) { set({ req_product_type: "", req_product: "", req_size: "", req_colour: "" }); render(); }
  });
  view.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("[data-own-product]")) { e.preventDefault(); view.querySelector("[data-use-product]").click(); }
  });

  box._refresh = () => render(); // redraw after the hidden values are filled in from outside (e.g. an existing customer)
  loadCatalog().then(() => render()).catch(() => {
    view.innerHTML = `<div class="error-box">${icon("alert")} Could not load the product pictures. You can still save the customer.</div>`;
  });
}
