// New Estimate = the customer portal: name & mobile → address → products → estimate.
// The customer can ask for several products; the last page prices each one (its own type, size, quantity and rate)
// and "Save customer & estimate" saves the customer and one estimate with a line per product.
// (Editing or copying an estimate, and "New Estimate" from a customer's page, still use the full estimate editor.)
import { api, qs } from "./api.js";
import { icon } from "./icons.js";
import { t } from "./i18n.js";
import { colourBg, productArt } from "./productart.js";
import { catalog, loadCatalog, perUnit, priceLabel, productOf, rateOf, requirementItems } from "./reqpicker.js";
import { productDetailsHTML } from "./assistant.js";
import { addDays, can, confirmDialog, describeItem, esc, formData, inr, isAdmin, num, rateUnit, setFieldError, showError, store, today, toast, uid } from "./ui.js";
import { openVoiceCustomer } from "./voicecustomer.js";
import { bindCustomerForm, customerFormHTML, saveCustomer } from "./pages/customers.js";
import { calcText, totalsHTML } from "./pages/docs_common.js";

const FIELDS = ["name", "phone", "whatsapp", "email", "address", "delivery_address", "city", "pincode", "state", "gstin", "notes"];
const FT = { ft: 1, in: 1 / 12, mm: 1 / 304.8, cm: 1 / 30.48 };
const round3 = (n) => Math.round(n * 1000) / 1000;

/** "8 x 4 ft" → { a: 8, b: 4, unit: "ft" } (null when it is not a length × width size). */
export function parseSize(text) {
  const m = String(text || "").trim().match(/^([\d.]+)\s*(?:x|×|by)\s*([\d.]+)\s*(ft|in|mm|cm)?$/i);
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[2]);
  return a > 0 && b > 0 ? { a, b, unit: (m[3] || "ft").toLowerCase() } : null;
}

export async function renderEstimatePortal(ctx) {
  const { root } = ctx;
  ctx.setTitle(t("newEstimate"));
  // always fresh: prices or products may have changed since the app was opened (same as the estimate editor)
  try { store.catalog = await api.get("/api/catalog"); } catch { await loadCatalog().catch(() => {}); }
  let existing = null;            // the saved customer being used (an existing one, or the one just saved)
  let dirty = false;
  const lines = new Map();        // product in the list (its _id) → its estimate line
  let voicePresets = new Map();   // product (its _id) → type / thickness and quantity said by voice
  let seq = 0;
  const token = uid();            // one estimate per visit, even if Save is tapped twice

  root.innerHTML = `
    <div class="info-box" style="margin-bottom:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">${icon("mic")}
      <span style="flex:1">New customer and their estimate, step by step. Prefer to speak? I will ask each detail one by one.</span>
      <button class="btn btn-primary" type="button" data-voice>${icon("mic")} Fill by voice</button></div>
    <div class="banner" data-existing hidden></div>
    <form class="card" novalidate>${customerFormHTML({}, { estimate: true, cancel: true })}</form>`;
  const form = root.querySelector("form");
  const estBox = form.querySelector("[data-estimate-page]");
  const picker = () => form.querySelector("[data-req-picker]");
  const leave = (hash) => { dirty = false; location.hash = hash; };

  // ---------------------------------------------------------- an existing customer (found by mobile number)
  /** keepProducts: the customer was just saved from this page — keep the products and everything typed for them. */
  function useCustomer(c, { keepProducts = false } = {}) {
    existing = c;
    for (const k of FIELDS) {
      const el = form.querySelector(`[name="${k}"]`);
      if (el) el.value = c[k] ?? (k === "state" ? "Tamil Nadu" : "");
    }
    const same = form.querySelector("[data-same]"); if (same) same.checked = !!c.whatsapp && c.whatsapp === c.phone;
    if (!keepProducts) { picker()?._setItems?.(requirementItems(c)); lines.clear(); }
    const b = root.querySelector("[data-existing]");
    b.hidden = false;
    b.className = "banner info";
    b.innerHTML = `${icon("user")}<span>Existing customer <b>${esc(c.name)}</b> (${esc(c.code)}). Their saved details are filled in${can("perm_edit_customers") ? " — any change you make is saved too" : ""}.</span>`;
    form.querySelector("[name=phone]").setAttribute("readonly", "");
  }
  async function useExistingById(c) {
    try { useCustomer((await api.get(`/api/customers/${c.id}`)).customer); }
    catch { useCustomer(c); }
    form._showPage(2); // straight to what they need
  }

  /** Puts answers (from the voice agent) into the form; an existing customer keeps their saved name and number. */
  function fillFields(d) {
    for (const k of FIELDS) {
      if (existing && (k === "name" || k === "phone")) continue;
      const el = form.querySelector(`[name="${k}"]`);
      if (el && d[k] != null && d[k] !== "") el.value = d[k];
    }
  }
  /** The products said by voice become the list; their type / thickness and quantity are used on the Estimate page. */
  function useVoiceProducts(products = []) {
    if (!products.length) return;
    const withIds = picker()._setItems(products);
    voicePresets = new Map(withIds.map((x, k) => [x._id, { variant: products[k].est_variant, qty: products[k].est_qty }]));
    lines.clear();
  }
  async function applyVoice(d) {
    dirty = true;
    let found = null;
    if (!existing && d.phone) { try { found = (await api.get("/api/customers/lookup" + qs({ phone: d.phone }))).customer; } catch {} }
    if (found) {
      const ok = await confirmDialog({ title: "Customer already exists", message: `<b>${esc(found.name)}</b> (${esc(found.code)}) already has this mobile number. Use this customer?`, ok: "Use this customer" });
      if (!ok) { fillFields(d); useVoiceProducts(d.products); form._showPage(0); setFieldError(form, "phone", `This mobile number already belongs to ${found.name} (${found.code})`); return; }
      try { useCustomer((await api.get(`/api/customers/${found.id}`)).customer); } catch { useCustomer(found); }
    }
    fillFields(d);
    useVoiceProducts(d.products);
    form._showPage(3);
  }
  root.querySelector("[data-voice]").addEventListener("click", () => {
    const typed = Object.fromEntries(Object.entries(formData(form)).filter(([k, v]) => v && !k.startsWith("req_") && !(k === "state" && v === "Tamil Nadu")));
    openVoiceCustomer({ initial: typed, mode: "estimate", onEstimate: applyVoice,
      onForm: (d) => { fillFields(d); useVoiceProducts(d.products); dirty = true; form._showPage(0); } });
  });
  form.addEventListener("input", (e) => { if (!e.target.closest("[data-estimate-page]")) dirty = true; });
  form.addEventListener("req-change", () => { dirty = true; }); // products added / removed / size or colour changed
  ctx.onLeave(async () => !dirty || !!(await confirmDialog({ title: "Leave without saving?", message: "The customer and estimate are not saved yet.", ok: "Leave", danger: true })));

  // ---------------------------------------------------------- page 4: the estimate (a line per product)
  /** The products in the list: those in the price list (priced here) and the others (saved, not priced). */
  function productsChosen() {
    const reqs = picker()?._items() || [];
    const priced = [], unpriced = [];
    for (const r of reqs) { const p = productOf(r.req_product); if (p) priced.push({ r, p }); else unpriced.push(r); }
    return { reqs, priced, unpriced };
  }

  function drawEstimate() {
    const d = formData(form);
    const { reqs, priced, unpriced } = productsChosen();
    if (!reqs.length) {
      estBox.innerHTML = `<div class="warn-box">${icon("alert")}<div><b>No product chosen yet.</b>
        <div class="small" style="margin-top:4px">Go back to <a href="#" data-goreq>Requirement</a> and tap the products the customer wants, or save the customer only.</div></div></div>`;
      estBox.querySelector("[data-goreq]").addEventListener("click", (e) => { e.preventDefault(); form._showPage(2); });
      setSaveEnabled(false);
      return;
    }
    // keep what was already typed for a product when coming back to this page
    for (const { r, p } of priced) {
      let ln = lines.get(r._id);
      if (!ln || ln.product_id !== p.id) { ln = newItem(p, r); lines.set(r._id, ln); }
      else Object.assign(ln, { specs: { ...ln.specs, ...specsFor(p, r.req_colour) }, notes: notesFor(p, r) });
      const vp = voicePresets.get(r._id);
      if (vp) { // what the voice agent heard: type / thickness (its Price List rate) and quantity
        const v = (p.variants || []).find((x) => x.name === vp.variant);
        if (v) { ln.variant_id = v.id; ln.rate = startRate(p, v.id); }
        if (Number(vp.qty) > 0) ln.qty = String(vp.qty);
        voicePresets.delete(r._id);
      }
    }
    for (const id of [...lines.keys()]) if (!priced.some((x) => x.r._id === id)) lines.delete(id); // removed products
    estBox.innerHTML = `
      <div class="est-customer">${icon("user")}<span>Customer: <b>${esc(d.name)}</b> · ${esc(d.phone)} — ${reqs.length} product${reqs.length === 1 ? "" : "s"}</span></div>
      ${priced.map(({ r, p }, k) => lineHTML(r, p, lines.get(r._id), k + 1, priced.length)).join("")}
      ${unpriced.length ? `<div class="warn-box est-note">${icon("alert")}<div><b>Not in the price list</b> — saved with the customer, not priced here:
        <ul style="margin:6px 0 0;padding-left:18px">${unpriced.map((r) => `<li>${esc([r.req_product || r.req_product_type, r.req_size, r.req_colour].filter(Boolean).join(" · "))}</li>`).join("")}</ul></div></div>` : ""}
      ${priced.length ? `<div class="est-total-box"><div class="est-total-head">${icon("rupee")} ${priced.length > 1 ? `Total for all ${priced.length} products` : "Total"}</div><div data-totals></div></div>`
        : `<div class="info-box est-note">${icon("info")}<div>None of the chosen products is in the price list, so there is nothing to price. Tap <b>Save customer only</b>, or choose a product picture on the Requirement page.</div></div>`}`;
    if (!priced.length) setSaveEnabled(false); // nothing to put on an estimate

    estBox.querySelectorAll("[data-lid]").forEach((sec) => {
      const ln = lines.get(sec.dataset.lid);
      const p = productOf(priced.find((x) => x.r._id === sec.dataset.lid)?.r.req_product);
      if (!ln || !p) return;
      sec.querySelectorAll("[data-variant]").forEach((b) => b.addEventListener("click", () => {
        ln.variant_id = Number(b.dataset.variant);
        ln.rate = startRate(p, ln.variant_id); // the Price List rate of this type
        drawEstimate();
      }));
      sec.querySelectorAll("[data-opt]").forEach((b) => b.addEventListener("click", () => {
        const k = b.dataset.opt;
        if (ln.specs[k] === b.dataset.val) delete ln.specs[k]; else ln.specs[k] = b.dataset.val;
        sec.querySelectorAll(`[data-opt="${CSS.escape(k)}"]`).forEach((x) => x.classList.toggle("on", ln.specs[k] === x.dataset.val));
        preview();
      }));
      sec.querySelectorAll("[data-num]").forEach((inp) => inp.addEventListener("input", () => {
        const v = inp.value.trim();
        ln[inp.dataset.num] = v === "" ? null : v;
        preview();
      }));
    });
    preview();
  }

  function lineHTML(r, p, ln, n, count) {
    const basis = p.pricing_basis;
    const variants = p.variants || [];
    const rateEditable = isAdmin() || p.price_mode === "range";
    const rate = rateOf(p, ln.variant_id);
    const options = Object.entries(p.options || {}).filter(([k, v]) => k !== "sizes" && Array.isArray(v) && v.length);
    const cats = catalog().categories;
    return `<section class="est-item" data-lid="${esc(r._id)}">
      ${count > 1 ? `<div class="est-item-head"><span class="req-item-no">${n}</span><b>${esc(p.name)}</b><span class="muted small">of ${count}</span></div>` : ""}
      <div class="est-card">
        <div class="req-chosen-img">${productArt(p, cats.find((c) => c.id === p.category_id))}</div>
        <div class="req-chosen-info">
          <div class="req-chosen-name">${esc(p.name)}</div>
          <div class="muted small">${esc(r.req_product_type || "")}${p.model_no ? ` · Model ${esc(p.model_no)}` : ""}</div>
          <div class="req-chosen-row"><span class="muted">Size</span><b>${esc(r.req_size || "—")}</b><span></span></div>
          <div class="req-chosen-row"><span class="muted">Colour</span><b class="req-colour-val">${colourBg(r.req_colour) ? `<span class="req-dot" style="background:${esc(colourBg(r.req_colour))}"></span>` : ""}${esc(r.req_colour || "—")}</b><span></span></div>
        </div></div>
      <details class="est-details" ${count === 1 && window.innerWidth > 640 ? "open" : ""}><summary>${icon("package")} Product details &amp; Price List rates
        <small class="ta muted" lang="ta">விவரம் &amp; விலை</small></summary>${productDetailsHTML(p)}</details>
      ${variants.length ? `<div class="est-variants"><div class="est-head"><b>Type / thickness</b><small class="ta" lang="ta">வகை</small><small>· rate for each</small></div>
        <div class="est-variant-row" role="group" aria-label="Type">${variants.map((v) => `<button type="button" class="est-variant ${ln.variant_id === v.id ? "on" : ""}" data-variant="${v.id}" aria-pressed="${ln.variant_id === v.id}">
          <span class="v-name">${esc(v.name)}</span><span class="v-price ${rateOf(p, v.id).set ? "" : "unset"}">${esc(priceLabel(p, v.id))}</span></button>`).join("")}</div></div>` : ""}
      ${options.map(([k, vals]) => `<div class="est-variants"><div class="est-head"><b>${esc(k)}</b><small>(optional)</small></div>
        <div class="chips" role="group" aria-label="${esc(k)}">${vals.map((v) => `<button type="button" class="chip sm ${ln.specs[k] === v ? "on" : ""}" data-opt="${esc(k)}" data-val="${esc(v)}">${esc(v)}</button>`).join("")}</div></div>`).join("")}
      <div class="est-rate-note ${rate.set ? "" : "unset"}">${icon(rate.set ? "rupee" : "alert")}<span>${priceNote(p, ln.variant_id, variants.length)}</span></div>
      <div class="est-grid">
        ${basis === "sqft" || basis === "cft" || basis === "rft" ? numField("length", "Length", "நீளம்", "ft", ln.length) : ""}
        ${basis === "sqft" ? numField("width", "Width", "அகலம்", "ft", ln.width) : ""}
        ${basis === "cft" ? numField("width", "Width", "அகலம்", "inch", ln.width) + numField("thickness", "Thickness", "தடிமன்", "inch", ln.thickness) : ""}
        ${numField("qty", "Quantity", "எண்ணிக்கை", p.unit, ln.qty)}
        ${rateEditable ? numField("rate", "Rate", "விலை", `₹${perUnit(p)}`, ln.rate ?? "", rangeHint(p, ln.variant_id)) : ""}
      </div>
      <div data-line-result></div>
    </section>`;
  }

  const numField = (key, label, ta, unit, val, hint = "") => `<div class="field"><label>${label} <small class="ta" lang="ta">${ta}</small><span class="est-unit">(${esc(unit)})</span></label>
      <input class="input" data-num="${key}" inputmode="decimal" autocomplete="off" value="${esc(val ?? "")}">${hint ? `<div class="hint">${hint}</div>` : ""}</div>`;
  function rangeHint(p, vid) {
    const r = rateOf(p, vid);
    if (p.price_mode === "range" && r.set) return `Allowed: ${inr(r.min)} – ${inr(r.max)}`;
    if (isAdmin()) return r.set ? `Price List rate: ${inr(r.price)} (you can change it)` : "Not in the Price List yet — enter the rate";
    return "";
  }
  /** The rate a line starts with: the Price List rate of the product / chosen type. */
  function startRate(p, vid) {
    const r = rateOf(p, vid);
    if (!r.set) return null;
    if (p.price_mode === "range") return String(r.price != null && r.price >= r.min && r.price <= r.max ? r.price : r.max);
    return isAdmin() ? String(r.price) : null; // staff: fixed prices always come from the Price List
  }
  function priceNote(p, vid, hasTypes) {
    if (hasTypes && vid == null) return "Each type has its own rate — tap one above.";
    const r = rateOf(p, vid);
    const name = p.name + (vid != null ? ` (${(p.variants || []).find((v) => v.id === vid)?.name})` : "");
    if (r.set) return `Price List rate for <b>${esc(name)}</b>: <b>${esc(priceLabel(p, vid))}</b>${p.price_mode === "range" ? " — choose the rate within this range" : ""} · GST ${num(p.gst_rate)}%`;
    return isAdmin() ? `<b>${esc(name)}</b> has no rate in the Price List yet. Enter the rate below, or set it in <a href="#/admin/prices">Price List</a>.`
      : `<b>${esc(name)}</b> has no rate in the Price List yet. Ask the admin to set it, or save the customer only.`;
  }
  /** What a line still needs before it can be priced ("" when ready). */
  function lineProblem(p, ln) {
    if ((p.variants || []).length && !ln.variant_id) return "Tap the <b>type / thickness</b> above to see the price.";
    const pos = (v) => Number(v) > 0;
    if (p.pricing_basis === "sqft" && !(pos(ln.length) && pos(ln.width))) return "Enter the <b>length and width</b>.";
    if (p.pricing_basis === "rft" && !pos(ln.length)) return "Enter the <b>length</b>.";
    if (p.pricing_basis === "cft" && !(pos(ln.length) && pos(ln.width) && pos(ln.thickness))) return "Enter the <b>length, width and thickness</b>.";
    if (!pos(ln.qty)) return "Enter the <b>quantity</b>.";
    if (!rateOf(p, ln.variant_id).set && !pos(ln.rate)) {
      return isAdmin() ? "Enter the <b>rate</b> — this product has no price in the Price List yet."
        : "This product has no price in the Price List yet. Ask the admin to set it, or tap <b>Save customer only</b>.";
    }
    return "";
  }

  function newItem(p, r) {
    const vid = (p.variants || []).length === 1 ? p.variants[0].id : null;
    const it = { product_id: p.id, variant_id: vid, qty: "1", length: null, width: null, thickness: null,
      rate: (p.variants || []).length && vid == null ? null : startRate(p, vid), specs: specsFor(p, r.req_colour), notes: notesFor(p, r) };
    const sz = parseSize(r.req_size);
    if (sz && (p.pricing_basis === "sqft" || p.pricing_basis === "rft")) {
      it.length = String(round3(sz.a * FT[sz.unit]));
      if (p.pricing_basis === "sqft") it.width = String(round3(sz.b * FT[sz.unit]));
    }
    // nothing said: start from the product's first standard size / a common timber size (all editable)
    const std = p.options?.sizes?.[0];
    if (it.length == null && p.pricing_basis === "sqft" && std) { it.length = String(std[0]); it.width = String(std[1]); }
    if (it.length == null && p.pricing_basis === "cft") { it.length = "8"; it.width = "6"; it.thickness = "2"; }
    if (it.length == null && p.pricing_basis === "rft") it.length = "7";
    return it;
  }
  function specsFor(p, colour) {
    if (!colour) return {};
    const has = (k) => (p.options?.[k] || []).some((x) => x.toLowerCase() === colour.toLowerCase());
    return { [has("Finish") && !has("Colour") ? "Finish" : "Colour"]: colour };
  }
  // a size that is not used as the measurement (e.g. for a door priced per piece) is kept as a note on the line
  const notesFor = (p, r) => (r.req_size && !(parseSize(r.req_size) && ["sqft", "rft"].includes(p.pricing_basis)) ? `Size: ${r.req_size}` : "");
  const payload = (ln) => ({ ...ln, rate: ln.rate === "" ? null : ln.rate });

  async function preview() {
    const totBox = estBox.querySelector("[data-totals]");
    if (!totBox) return;
    const my = ++seq;
    const { priced } = productsChosen();
    const ready = [];
    let waiting = 0;
    for (const { r, p } of priced) {
      const ln = lines.get(r._id);
      const box = estBox.querySelector(`[data-lid="${CSS.escape(r._id)}"] [data-line-result]`);
      if (!ln || !box) continue;
      const msg = lineProblem(p, ln);
      if (msg) { box.innerHTML = `<div class="info-box">${icon("info")}<div>${msg}</div></div>`; waiting++; }
      else ready.push({ ln, box });
    }
    if (!ready.length) {
      totBox.innerHTML = `<div class="small muted">The total appears when ${priced.length > 1 ? "each product has" : "the product has"} its details.</div>`;
      setSaveEnabled(false);
      return;
    }
    const d = formData(form);
    // GST follows the state on the form (a changed state is saved with the customer)
    const code = store.meta.states.find((x) => x.name === (d.state || "Tamil Nadu"))?.code;
    const body = { items: ready.map((x) => payload(x.ln)) };
    if (existing) body.customer_id = existing.id;
    if (code) body.place_state_code = code;
    try {
      const r = await api.post("/api/calc", body);
      if (my !== seq) return;
      ready.forEach((x, k) => { x.box.innerHTML = lineResultHTML(r.items[k]); });
      totBox.innerHTML = `${totalsHTML({ ...r.totals, supply_type: r.supply_type })}
        <div class="small muted" style="margin-top:6px">Place of supply: ${esc(r.place_state)} (${r.supply_type === "intra" ? "CGST + SGST" : "IGST"})</div>
        ${waiting ? `<div class="warn-box" style="margin-top:10px">${icon("alert")}<div>${waiting} product${waiting === 1 ? " still needs" : "s still need"} details (see above) — not in this total yet.</div></div>` : ""}`;
      setSaveEnabled(!waiting);
    } catch (e) {
      if (my !== seq) return;
      const m = /^items\.(\d+)\./.exec(e.field || "");
      const target = m ? ready[Number(m[1]) - 1]?.box : null; // the server numbers lines from 1
      (target || totBox).innerHTML = `<div class="warn-box">${icon("alert")}<div>${esc(String(e.message).replace(/^Line \d+: /, ""))}</div></div>`;
      if (target) totBox.innerHTML = "";
      setSaveEnabled(false);
    }
  }
  const lineResultHTML = (ln) => `<div class="est-line">
      <div class="row"><span><b>${esc(ln.name)}</b>${ln.variant_name ? ` · ${esc(ln.variant_name)}` : ""}</span><span class="muted">${num(ln.gst_rate)}% GST${ln.hsn ? ` · HSN ${esc(ln.hsn)}` : ""}</span></div>
      ${describeItem(ln) ? `<div class="small muted" style="margin-bottom:4px">${esc(describeItem(ln))}</div>` : ""}
      ${ln.pricing_basis !== "unit" ? `<div class="row"><span class="muted">Measure</span><b>${num(ln.measure)} ${esc({ sqft: "sq.ft", cft: "cu.ft", rft: "r.ft" }[ln.pricing_basis] || "")}</b></div>` : ""}
      <div class="row"><span class="muted">Quantity</span><b>${num(ln.qty)} ${esc(ln.unit)}</b></div>
      <div class="row"><span class="muted">Rate</span><b>${inr(ln.rate)} ${esc(rateUnit(ln))}</b></div>
      <div class="row"><span>Amount</span><b>${inr(ln.gross ?? ln.taxable)}</b></div>
      <div class="calc-line">${icon("rupee")}<span>${calcText(ln)}</span></div></div>`;
  const setSaveEnabled = (on) => { const b = form.querySelector("[data-save]"); if (b) b.disabled = !on; };

  // ---------------------------------------------------------- saving
  async function saveTheCustomer() {
    if (!existing) {
      const c = await saveCustomer(form, null, { onUseExisting: (c) => useExistingById(c) });
      if (c) useCustomer(c, { keepProducts: true }); // the estimate may still fail: keep what was typed
      return c;
    }
    if (can("perm_edit_customers")) {
      try {
        const r = await api.put(`/api/customers/${existing.id}`, formData(form));
        existing = r.customer;
      } catch (e) { if (e.field) form._showField(e.field); showError(form, e); return null; }
    }
    return existing;
  }

  bindCustomerForm(form, {
    onCancel: () => { location.hash = "#/estimates"; },
    onUseExisting: (c) => useExistingById(c),
    skipLookup: (phone) => !!existing && existing.phone === phone,
    onPage: (n) => {
      if (n === 3) drawEstimate();
      else setSaveEnabled(true);
    },
    onSaveOnly: async () => {
      const c = await saveTheCustomer();
      if (c) leave(`#/customers/${c.id}`);
    },
    onSave: async () => {
      const { priced, unpriced } = productsChosen();
      const items = priced.map(({ r }) => lines.get(r._id)).filter(Boolean).map(payload);
      if (!items.length) { toast("Choose at least one product from the price list, or tap Save customer only", "err"); return; }
      const c = await saveTheCustomer();
      if (!c) return;
      try {
        const r = await api.post("/api/estimates", {
          customer_id: c.id, items, discount_type: "none", discount_value: 0, place_state_code: c.state_code,
          estimate_date: today(), valid_until: addDays(today(), Number(store.meta.settings.estimate_validity_days || 15)),
          billing_address: [c.address, c.city, c.pincode].filter(Boolean).join(", "), delivery_address: c.delivery_address || "",
          notes: unpriced.length ? `Also asked for (not in the price list): ${unpriced.map((x) => [x.req_product || x.req_product_type, x.req_size, x.req_colour].filter(Boolean).join(" ")).join("; ")}` : "",
          client_token: token,
        });
        toast(`Estimate saved · ${r.estimate.number}`, "ok");
        leave(`#/estimates/${r.estimate.id}?new=1`);
      } catch (e) {
        form._showPage(3);
        toast(`Customer is saved. The estimate could not be saved: ${e.message}`, "err");
      }
    },
  });
}
