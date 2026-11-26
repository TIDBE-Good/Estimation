// New Estimate = the customer portal: name & mobile → address → requirement → estimate.
// The last page prices the chosen product; "Save customer & estimate" saves the customer and a real estimate.
// (Editing or copying an estimate, and "New Estimate" from a customer's page, still use the full estimate editor.)
import { api, qs } from "./api.js";
import { icon } from "./icons.js";
import { t } from "./i18n.js";
import { categoryArt, colourBg, productArt } from "./productart.js";
import { catalog, categoryOf, loadCatalog, perUnit, priceLabel, productOf, rateOf } from "./reqpicker.js";
import { productDetailsHTML } from "./assistant.js";
import { addDays, can, confirmDialog, describeItem, esc, formData, inr, isAdmin, num, rateUnit, setFieldError, showError, store, today, toast, uid } from "./ui.js";
import { openVoiceCustomer } from "./voicecustomer.js";
import { bindCustomerForm, customerFormHTML, saveCustomer } from "./pages/customers.js";
import { calcText, totalsHTML } from "./pages/docs_common.js";

const FIELDS = ["name", "phone", "whatsapp", "email", "address", "delivery_address", "city", "pincode", "state", "gstin", "notes",
  "req_product_type", "req_product", "req_size", "req_colour"];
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
  let existing = null;   // the saved customer being used (an existing one, or the one just saved)
  let dirty = false;
  let item = null;       // the estimate line being built on the last page
  let seq = 0;
  let voicePreset = null; // type / thickness and quantity said by voice, applied on the Estimate page
  const token = uid();   // one estimate per visit, even if Save is tapped twice

  root.innerHTML = `
    <div class="info-box" style="margin-bottom:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">${icon("mic")}
      <span style="flex:1">New customer and their estimate, step by step. Prefer to speak? I will ask each detail one by one.</span>
      <button class="btn btn-primary" type="button" data-voice>${icon("mic")} Fill by voice</button></div>
    <div class="banner" data-existing hidden></div>
    <form class="card" novalidate>${customerFormHTML({}, { estimate: true, cancel: true })}</form>`;
  const form = root.querySelector("form");
  const estBox = form.querySelector("[data-estimate-page]");
  const leave = (hash) => { dirty = false; location.hash = hash; };

  // ---------------------------------------------------------- an existing customer (found by mobile number)
  function useCustomer(c) {
    existing = c;
    for (const k of FIELDS) {
      const el = form.querySelector(`[name="${k}"]`);
      if (el) el.value = c[k] ?? (k === "state" ? "Tamil Nadu" : "");
    }
    const same = form.querySelector("[data-same]"); if (same) same.checked = !!c.whatsapp && c.whatsapp === c.phone;
    form.querySelector("[data-req-picker]")?._refresh?.();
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
    form.querySelector("[data-req-picker]")?._refresh?.();
  }
  async function applyVoice(d) {
    dirty = true;
    let found = null;
    if (!existing && d.phone) { try { found = (await api.get("/api/customers/lookup" + qs({ phone: d.phone }))).customer; } catch {} }
    if (found) {
      const ok = await confirmDialog({ title: "Customer already exists", message: `<b>${esc(found.name)}</b> (${esc(found.code)}) already has this mobile number. Use this customer?`, ok: "Use this customer" });
      if (!ok) { fillFields(d); form._showPage(0); setFieldError(form, "phone", `This mobile number already belongs to ${found.name} (${found.code})`); return; }
      try { useCustomer((await api.get(`/api/customers/${found.id}`)).customer); } catch { useCustomer(found); }
    }
    fillFields(d);
    voicePreset = { variant: d.est_variant, qty: d.est_qty };
    item = null; // build the line afresh for what was said
    form._showPage(3);
  }
  root.querySelector("[data-voice]").addEventListener("click", () => {
    const typed = Object.fromEntries(Object.entries(formData(form)).filter(([k, v]) => v && !(k === "state" && v === "Tamil Nadu")));
    openVoiceCustomer({ initial: typed, mode: "estimate", onEstimate: applyVoice, onForm: (d) => { fillFields(d); dirty = true; form._showPage(0); } });
  });
  form.addEventListener("input", (e) => { if (!e.target.closest("[data-estimate-page]")) dirty = true; });
  form.addEventListener("click", (e) => { if (e.target.closest(".pick, [data-clear]")) dirty = true; });
  ctx.onLeave(async () => !dirty || !!(await confirmDialog({ title: "Leave without saving?", message: "The customer and estimate are not saved yet.", ok: "Leave", danger: true })));

  // ---------------------------------------------------------- page 4: the estimate
  function drawEstimate() {
    const d = formData(form);
    const p = productOf(d.req_product);
    const cats = catalog().categories;
    if (!d.req_product) {
      item = null;
      estBox.innerHTML = `<div class="warn-box">${icon("alert")}<div><b>No product chosen yet.</b>
        <div class="small" style="margin-top:4px">Go back to <a href="#" data-goreq>Requirement</a> and tap the product the customer wants, or save the customer only.</div></div></div>`;
      estBox.querySelector("[data-goreq]").addEventListener("click", (e) => { e.preventDefault(); form._showPage(2); });
      return;
    }
    if (!p) {
      item = null;
      estBox.innerHTML = `${cardHTML(d, null, categoryArt(categoryOf(d.req_product_type) || { name: d.req_product_type }))}
        <div class="warn-box est-note">${icon("alert")}<div><b>“${esc(d.req_product)}” is not in the price list</b>, so it cannot be priced here.
        <div class="small" style="margin-top:4px">Choose a product picture on the <a href="#" data-goreq>Requirement</a> page, or save the customer only.</div></div></div>`;
      estBox.querySelector("[data-goreq]").addEventListener("click", (e) => { e.preventDefault(); form._showPage(2); });
      return;
    }
    // keep what was already typed when coming back to this page for the same product
    if (!item || item.product_id !== p.id) item = newItem(p, d);
    if (voicePreset) { // what the voice agent heard: type / thickness (its Price List rate) and quantity
      const v = (p.variants || []).find((x) => x.name === voicePreset.variant);
      if (v) { item.variant_id = v.id; item.rate = startRate(p, v.id); }
      if (Number(voicePreset.qty) > 0) item.qty = String(voicePreset.qty);
      voicePreset = null;
    }
    else Object.assign(item, { specs: { ...item.specs, ...specsFor(p, d.req_colour) }, notes: notesFor(p, d) });
    const basis = p.pricing_basis;
    const variants = p.variants || [];
    const rangeMode = p.price_mode === "range";
    const rateEditable = isAdmin() || rangeMode;
    const rate = rateOf(p, item.variant_id);
    const options = Object.entries(p.options || {}).filter(([k, v]) => k !== "sizes" && Array.isArray(v) && v.length);
    estBox.innerHTML = `
      ${cardHTML(d, p, productArt(p, cats.find((c) => c.id === p.category_id)))}
      <details class="est-details" ${window.innerWidth > 640 ? "open" : ""}><summary>${icon("package")} Product details &amp; Price List rates
        <small class="ta muted" lang="ta">விவரம் &amp; விலை</small></summary>${productDetailsHTML(p)}</details>
      ${variants.length ? `<div class="est-variants"><div class="est-head"><b>Type / thickness</b><small class="ta" lang="ta">வகை</small><small>· rate for each</small></div>
        <div class="est-variant-row" role="group" aria-label="Type">${variants.map((v) => `<button type="button" class="est-variant ${item.variant_id === v.id ? "on" : ""}" data-variant="${v.id}" aria-pressed="${item.variant_id === v.id}">
          <span class="v-name">${esc(v.name)}</span><span class="v-price ${rateOf(p, v.id).set ? "" : "unset"}">${esc(priceLabel(p, v.id))}</span></button>`).join("")}</div></div>` : ""}
      ${options.map(([k, vals]) => `<div class="est-variants"><div class="est-head"><b>${esc(k)}</b><small>(optional)</small></div>
        <div class="chips" role="group" aria-label="${esc(k)}">${vals.map((v) => `<button type="button" class="chip sm ${item.specs[k] === v ? "on" : ""}" data-opt="${esc(k)}" data-val="${esc(v)}">${esc(v)}</button>`).join("")}</div></div>`).join("")}
      <div class="est-rate-note ${rate.set ? "" : "unset"}">${icon(rate.set ? "rupee" : "alert")}<span>${priceNote(p, item.variant_id, variants.length)}</span></div>
      <div class="est-grid">
        ${basis === "sqft" || basis === "cft" || basis === "rft" ? numField("length", "Length", "நீளம்", "ft", item.length) : ""}
        ${basis === "sqft" ? numField("width", "Width", "அகலம்", "ft", item.width) : ""}
        ${basis === "cft" ? numField("width", "Width", "அகலம்", "inch", item.width) + numField("thickness", "Thickness", "தடிமன்", "inch", item.thickness) : ""}
        ${numField("qty", "Quantity", "எண்ணிக்கை", p.unit, item.qty)}
        ${rateEditable ? numField("rate", "Rate", "விலை", `₹${perUnit(p)}`, item.rate ?? "", rangeHint(p, item.variant_id)) : ""}
      </div>
      <div class="est-result"><div data-line></div><div data-totals></div></div>`;
    estBox.querySelectorAll("[data-variant]").forEach((b) => b.addEventListener("click", () => {
      item.variant_id = Number(b.dataset.variant);
      item.rate = startRate(p, item.variant_id); // the Price List rate of this type
      drawEstimate();
    }));
    estBox.querySelectorAll("[data-opt]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.opt;
      if (item.specs[k] === b.dataset.val) delete item.specs[k]; else item.specs[k] = b.dataset.val;
      estBox.querySelectorAll(`[data-opt="${CSS.escape(k)}"]`).forEach((x) => x.classList.toggle("on", item.specs[k] === x.dataset.val));
      preview();
    }));
    estBox.querySelectorAll("[data-num]").forEach((inp) => inp.addEventListener("input", () => {
      const v = inp.value.trim();
      item[inp.dataset.num] = v === "" ? null : v;
      preview();
    }));
    preview();
  }

  const cardHTML = (d, p, art) => `<div class="est-card">
      <div class="req-chosen-img">${art}</div>
      <div class="req-chosen-info">
        <div class="req-chosen-name">${esc(d.req_product)}</div>
        <div class="muted small">${esc(d.req_product_type || "")}${p?.model_no ? ` · Model ${esc(p.model_no)}` : ""}</div>
        <div class="req-chosen-row"><span class="muted">Size</span><b>${esc(d.req_size || "—")}</b><span></span></div>
        <div class="req-chosen-row"><span class="muted">Colour</span><b class="req-colour-val">${colourBg(d.req_colour) ? `<span class="req-dot" style="background:${esc(colourBg(d.req_colour))}"></span>` : ""}${esc(d.req_colour || "—")}</b><span></span></div>
        <div class="small muted">Customer: <b>${esc(d.name)}</b> · ${esc(d.phone)}</div>
      </div></div>`;
  const numField = (key, label, ta, unit, val, hint = "") => `<div class="field"><label>${label} <small class="ta" lang="ta">${ta}</small><span class="est-unit">(${esc(unit)})</span></label>
      <input class="input" data-num="${key}" inputmode="decimal" autocomplete="off" value="${esc(val ?? "")}">${hint ? `<div class="hint">${hint}</div>` : ""}</div>`;
  function rangeHint(p, vid) {
    const r = rateOf(p, vid);
    if (p.price_mode === "range" && r.set) return `Allowed: ${inr(r.min)} – ${inr(r.max)}`;
    if (isAdmin()) return r.set ? `Price List rate: ${inr(r.price)} (you can change it)` : "Not in the Price List yet — enter the rate";
    return "";
  }
  /** The rate the estimate starts with: the Price List rate of the product / chosen type. */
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

  function newItem(p, d) {
    const vid = (p.variants || []).length === 1 ? p.variants[0].id : null;
    const it = { product_id: p.id, variant_id: vid, qty: "1", length: null, width: null, thickness: null,
      rate: (p.variants || []).length && vid == null ? null : startRate(p, vid), specs: specsFor(p, d.req_colour), notes: notesFor(p, d) };
    const sz = parseSize(d.req_size);
    if (sz && (p.pricing_basis === "sqft" || p.pricing_basis === "rft")) {
      it.length = String(round3(sz.a * FT[sz.unit]));
      if (p.pricing_basis === "sqft") it.width = String(round3(sz.b * FT[sz.unit]));
    }
    return it;
  }
  function specsFor(p, colour) {
    if (!colour) return {};
    const has = (k) => (p.options?.[k] || []).some((x) => x.toLowerCase() === colour.toLowerCase());
    return { [has("Finish") && !has("Colour") ? "Finish" : "Colour"]: colour };
  }
  // a size that is not used as the measurement (e.g. for a door priced per piece) is kept as a note on the line
  const notesFor = (p, d) => (d.req_size && !(parseSize(d.req_size) && ["sqft", "rft"].includes(p.pricing_basis)) ? `Size: ${d.req_size}` : "");

  const payloadItem = () => ({ ...item, rate: item.rate === "" ? null : item.rate });
  const estimatePayload = (customerId) => ({ customer_id: customerId, items: [payloadItem()] });

  async function preview() {
    const lineBox = estBox.querySelector("[data-line]"), totBox = estBox.querySelector("[data-totals]");
    if (!lineBox) return;
    const my = ++seq;
    const p = productOf(formData(form).req_product);
    const ask = (msg) => { lineBox.innerHTML = `<div class="info-box">${icon("info")}<div>${msg}</div></div>`; totBox.innerHTML = ""; setSaveEnabled(false); };
    if ((p?.variants || []).length && !item.variant_id) return ask("Tap the <b>type / thickness</b> above to see the price.");
    if (!(Number(item.qty) > 0)) return ask("Enter the <b>quantity</b>.");
    if (p && !rateOf(p, item.variant_id).set && !(Number(item.rate) > 0)) {
      return ask(isAdmin() ? "Enter the <b>rate</b> — this product has no price in the Price List yet."
        : "This product has no price in the Price List yet. Ask the admin to set it, or tap <b>Save customer only</b>.");
    }
    const d = formData(form);
    // GST follows the state on the form (a changed state is saved with the customer)
    const code = store.meta.states.find((x) => x.name === (d.state || "Tamil Nadu"))?.code;
    const body = existing ? estimatePayload(existing.id) : { items: [payloadItem()] };
    if (code) body.place_state_code = code;
    try {
      const r = await api.post("/api/calc", body);
      if (my !== seq) return;
      const ln = r.items[0];
      lineBox.innerHTML = `<div class="est-line">
        <div class="row"><span><b>${esc(ln.name)}</b>${ln.variant_name ? ` · ${esc(ln.variant_name)}` : ""}</span><span class="muted">${num(ln.gst_rate)}% GST${ln.hsn ? ` · HSN ${esc(ln.hsn)}` : ""}</span></div>
        ${describeItem(ln) ? `<div class="small muted" style="margin-bottom:4px">${esc(describeItem(ln))}</div>` : ""}
        ${ln.pricing_basis !== "unit" ? `<div class="row"><span class="muted">Measure</span><b>${num(ln.measure)} ${esc({ sqft: "sq.ft", cft: "cu.ft", rft: "r.ft" }[ln.pricing_basis] || "")}</b></div>` : ""}
        <div class="row"><span class="muted">Quantity</span><b>${num(ln.qty)} ${esc(ln.unit)}</b></div>
        <div class="row"><span class="muted">Rate</span><b>${inr(ln.rate)} ${esc(rateUnit(ln))}</b></div>
        <div class="row"><span>Amount</span><b>${inr(ln.gross ?? ln.taxable)}</b></div>
        <div class="calc-line">${icon("rupee")}<span>${calcText(ln)}</span></div>
        <div class="small muted" style="margin-top:6px">Place of supply: ${esc(r.place_state)} (${r.supply_type === "intra" ? "CGST + SGST" : "IGST"})</div></div>`;
      totBox.innerHTML = totalsHTML({ ...r.totals, supply_type: r.supply_type });
      setSaveEnabled(true);
    } catch (e) {
      if (my !== seq) return;
      lineBox.innerHTML = `<div class="warn-box">${icon("alert")}<div>${esc(e.message)}</div></div>`;
      totBox.innerHTML = "";
      setSaveEnabled(false);
    }
  }
  const setSaveEnabled = (on) => { const b = form.querySelector("[data-save]"); if (b) b.disabled = !on; };

  // ---------------------------------------------------------- saving
  async function saveTheCustomer() {
    if (!existing) {
      const c = await saveCustomer(form, null, { onUseExisting: (c) => useExistingById(c) });
      if (c) { existing = c; useCustomer(c); }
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
      if (!item) { toast("Choose a product from the price list first, or tap Save customer only", "err"); return; }
      const c = await saveTheCustomer();
      if (!c) return;
      const d = formData(form);
      try {
        const r = await api.post("/api/estimates", {
          ...estimatePayload(c.id), discount_type: "none", discount_value: 0, place_state_code: c.state_code,
          estimate_date: today(), valid_until: addDays(today(), Number(store.meta.settings.estimate_validity_days || 15)),
          billing_address: [c.address, c.city, c.pincode].filter(Boolean).join(", "), delivery_address: c.delivery_address || "",
          notes: [d.req_size && `Size: ${d.req_size}`, d.req_colour && `Colour: ${d.req_colour}`].filter(Boolean).join(" · "),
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
