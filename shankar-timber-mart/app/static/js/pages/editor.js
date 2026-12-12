// Guided estimate builder: 1 Customer → 2 Items → 3 Review & Save.
import { api, qs } from "../api.js";
import { icon } from "../icons.js";
import { L, t } from "../i18n.js";
import { loadCatalog } from "../app.js";
import { openAssistant, registerEditor, takePending } from "../assistant.js";
import { busy, can, scrollMode, confirmDialog, debounce, describeItem, emptyHTML, esc, field, initials, inr, isAdmin, modal, num, rateUnit, setFieldError, clearErrors, showError, store, today, toast, uid, addDays } from "../ui.js";
import { openConvertDialog, taxTableHTML, totalsHTML } from "./docs_common.js";
import { openCustomerModal } from "./customers.js";

const BASIS = { sqft: "sq.ft", cft: "cu.ft", rft: "r.ft" };

export async function render(ctx) {
  const { root, params, query } = ctx;
  if (!params.id && !query.customer) return (await import("../estimateportal.js")).renderEstimatePortal(ctx);
  const cat = await loadCatalog(true);
  const P = Object.fromEntries(cat.products.map((p) => [p.id, p]));
  const C = Object.fromEntries(cat.categories.map((c) => [c.id, c]));
  const isEdit = !!params.id && location.hash.includes("/edit");
  const isCopy = !!params.id && location.hash.includes("/copy");

  const st = {
    customer: null, items: [], discount_type: "none", discount_value: "", estimate_date: today(),
    valid_until: addDays(today(), Number(store.meta.settings.estimate_validity_days || 15)), place_state_code: "",
    billing_address: "", delivery_address: "", notes: "", client_token: uid(), step: 1, preview: null, previewError: null,
    category: null, search: "",
  };
  let dirty = false;
  const touch = () => { dirty = true; };

  if (params.id) {
    const e = (await api.get(`/api/estimates/${params.id}`)).estimate;
    if (isEdit && !e.can_edit) { root.innerHTML = `<div class="error-box">${icon("lock")} This estimate cannot be edited (it is ${esc(e.status)} or not yours).</div>`; return; }
    st.customer = (await api.get(`/api/customers/${e.customer_id}`).catch(() => null))?.customer;
    st.items = e.items.map((it) => ({ _k: uid(), product_id: it.product_id, variant_id: it.variant_id, qty: it.qty, length: it.length, width: it.width, thickness: it.thickness, rate: it.rate, specs: it.specs || {}, notes: it.notes || "" }))
      .filter((it) => P[it.product_id]);
    if (st.items.length < e.items.length) toast("Some items are no longer in the catalogue and were left out", "err");
    Object.assign(st, { discount_type: e.discount_type, discount_value: e.discount_value || "", notes: e.notes || "", place_state_code: e.place_state_code,
      billing_address: e.billing_address || "", delivery_address: e.delivery_address || "" });
    if (isEdit) { st.estimate_date = e.estimate_date; st.valid_until = e.valid_until; }
    st.step = 2;
    ctx.setTitle(isEdit ? `Edit ${e.number}` : `Copy of ${e.number}`);
  } else if (query.customer) {
    try { setCustomer((await api.get(`/api/customers/${query.customer}`)).customer); st.step = 2; } catch {}
  }

  // ------------------------------------------------------------ layout
  root.innerHTML = `
    <div class="steps" role="tablist">
      <button class="step" data-step="1"><span class="num">1</span>${L("customer")}</button>
      <button class="step" data-step="2"><span class="num">2</span>${L("items")}</button>
      <button class="step" data-step="3"><span class="num">3</span>${L("review")}</button>
    </div>
    <section data-s="1"></section><section data-s="2"></section><section data-s="3"></section>
    <div class="sticky-bar"><div class="total" data-total></div><div class="btn-row" data-nav></div></div>`;
  if (!root.isConnected) return; // the person already moved to another page while this one was loading
  document.body.classList.add("has-sticky");
  ctx.setActions(`<button class="btn" data-voice>${icon("mic")} <span class="desktop-only">${t("assistant")}</span></button>`).querySelector("[data-voice]").addEventListener("click", () => openAssistant());

  root.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => go(Number(b.dataset.step))));
  const unregister = registerEditor(applyAssistant);
  ctx.onLeave(async () => {
    if (dirty && !(await confirmDialog({ title: "Leave without saving?", message: "This estimate is not saved yet. Your items will be lost.", ok: "Leave", danger: true }))) return false;
    unregister();
    document.body.classList.remove("has-sticky");
    return true;
  });

  function go(step) {
    if (step >= 2 && !st.customer) { toast("First choose the customer", "err"); step = 1; }
    if (step === 3 && !st.items.length) { toast("Add at least one item", "err"); step = 2; }
    st.step = step;
    root.querySelectorAll("[data-step]").forEach((b) => {
      const n = Number(b.dataset.step);
      b.classList.toggle("on", n === step); b.classList.toggle("done", n < step);
    });
    root.querySelectorAll("[data-s]").forEach((s) => (s.hidden = Number(s.dataset.s) !== step));
    if (step === 1) drawCustomer();
    if (step === 2) drawItems();
    if (step === 3) drawReview();
    drawBar();
    window.scrollTo({ top: 0, behavior: scrollMode() });
  }

  // ------------------------------------------------------------ sticky bar
  function drawBar() {
    const tot = root.querySelector("[data-total]");
    const p = st.preview;
    tot.innerHTML = st.items.length
      ? `${p ? inr(p.totals.grand_total) : st.previewError ? `<span style="color:var(--danger);font-size:1rem">${icon("alert")} Check items</span>` : '<span class="spin"></span>'}<small>${st.items.length} item${st.items.length > 1 ? "s" : ""} · incl. GST</small>`
      : `<small>${st.customer ? esc(st.customer.name) : "No customer yet"}</small>`;
    const nav = root.querySelector("[data-nav]");
    const back = st.step > 1 ? `<button class="btn" data-go="${st.step - 1}">${icon("left")} ${t("back")}</button>` : "";
    if (st.step < 3) nav.innerHTML = `${back}<button class="btn btn-primary btn-lg" data-go="${st.step + 1}" ${st.step === 1 && !st.customer ? "disabled" : ""} ${st.step === 2 && !st.items.length ? "disabled" : ""}>${t("next")} ${icon("right")}</button>`;
    else nav.innerHTML = `${back}${can("perm_create_invoice") && !isEdit ? `<button class="btn" data-save="bill">${icon("receipt")} ${L("saveAndInvoice")}</button>` : ""}<button class="btn btn-primary btn-lg" data-save="est">${icon("check")} ${isEdit ? "Save changes" : L("saveEstimate")}</button>`;
    nav.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => go(Number(b.dataset.go))));
    nav.querySelectorAll("[data-save]").forEach((b) => b.addEventListener("click", () => save(b, b.dataset.save === "bill")));
  }

  // ------------------------------------------------------------ step 1: customer
  function setCustomer(c) {
    st.customer = c;
    st.place_state_code = c.state_code;
    st.billing_address = [c.address, c.city, c.pincode].filter(Boolean).join(", ");
    st.delivery_address = c.delivery_address || "";
  }
  function drawCustomer() {
    const box = root.querySelector('[data-s="1"]');
    const c = st.customer;
    box.innerHTML = `
      ${c ? `<div class="cust-pick"><div class="avatar">${esc(initials(c.name))}</div><div class="grow"><b style="font-size:1.15rem">${esc(c.name)}</b>
        <div class="small muted">${esc(c.code)} · ${esc(c.phone)} · ${esc(c.state)}${c.gstin ? " · GSTIN " + esc(c.gstin) : ""}</div></div>
        <button class="btn" data-change>${icon("refresh")} Change</button></div>` : ""}
      <div class="card" style="margin-top:${c ? "16px" : "0"}">
        <h3 style="margin-bottom:12px">${c ? "Choose a different customer" : L("selectCustomer")}</h3>
        <div class="searchbox">${icon("search")}<input class="input" type="search" data-cq placeholder="Type phone number or name…" aria-label="Search customer"></div>
        <div data-cres style="margin-top:12px"></div>
        <div class="small muted" style="margin-top:10px">${icon("info")} Pick an existing customer, or add a new one.</div>
        <div class="btn-row" style="margin-top:14px">
          <button class="btn btn-primary btn-lg" data-newc>${icon("userPlus")} Add new customer</button>
          <button class="btn btn-lg" data-speak>${icon("mic")} Speak the order</button>
        </div>
      </div>`;
    box.querySelector("[data-change]")?.addEventListener("click", () => box.querySelector("[data-cq]").focus());
    box.querySelector("[data-speak]").addEventListener("click", () => openAssistant());
    // the same 3-page customer form as Estimates › Customers; the estimate then carries on with the new customer
    box.querySelector("[data-newc]").addEventListener("click", () => openCustomerModal({
      initial: guessFromQuery(box.querySelector("[data-cq]").value),
      onSaved: (cu) => { setCustomer(cu); touch(); refresh(); go(2); },
    }));
    const q = box.querySelector("[data-cq]");
    const res = box.querySelector("[data-cres]");
    const search = debounce(async () => {
      const v = q.value.trim();
      if (!v) { res.innerHTML = ""; return; }
      try {
        const d = await api.get("/api/customers" + qs({ q: v, size: 8 }));
        res.innerHTML = d.items.length ? `<div class="list">${d.items.map((x) => `<button class="row-card" data-pick="${x.id}" style="text-align:left;width:100%"><div class="avatar">${esc(initials(x.name))}</div><div class="grow"><div class="t1">${esc(x.name)}</div><div class="t2">${esc(x.code)} · ${esc(x.phone)}${x.city ? " · " + esc(x.city) : ""}</div></div>${icon("check")}</button>`).join("")}</div>`
          : `<div class="muted">No customer found. Tap <b>Add new customer</b> to add them.</div>`;
        res.querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", async () => {
          try { setCustomer((await api.get(`/api/customers/${b.dataset.pick}`)).customer); touch(); refresh(); go(2); } catch (e) { showError(root, e); }
        }));
      } catch (e) { res.innerHTML = `<div class="error-box">${esc(e.message)}</div>`; }
    }, 250);
    q.addEventListener("input", search);
    if (!c && window.innerWidth > 640) setTimeout(() => q.focus(), 50);
  }

  /** Typed search text → a head start for the new-customer form (digits = mobile, words = name). */
  function guessFromQuery(v) {
    v = (v || "").trim();
    const digits = v.replace(/\D/g, "");
    return /^[\d\s+()-]+$/.test(v) && digits.length >= 6 ? { phone: digits.slice(-10) } : v ? { name: v } : {};
  }

  // ------------------------------------------------------------ step 2: items
  function drawItems() {
    const box = root.querySelector('[data-s="2"]');
    const goodsCats = cat.categories.filter((c) => c.name !== "Charges");
    const charges = cat.categories.find((c) => c.name === "Charges");
    const chargeProducts = charges ? cat.products.filter((p) => p.category_id === charges.id) : [];
    box.innerHTML = `
      <div class="card">
        <div class="card-head"><h3>${L("addItem")}</h3></div>
        <div class="searchbox">${icon("search")}<input class="input" type="search" data-ps value="${esc(st.search)}" placeholder="Search product or model no: plywood, flush door, DX-101…" aria-label="Search products"></div>
        <div class="cat-tiles" style="margin-top:14px">${goodsCats.map((c) => `<button class="cat-tile ${st.category === c.id ? "on" : ""}" data-cat="${c.id}">${icon(c.icon)}<span>${esc(c.name)}<small class="ta" lang="ta">${esc(c.name_ta || "")}</small></span></button>`).join("")}</div>
        <div data-plist style="margin-top:14px"></div>
      </div>
      ${chargeProducts.length ? `<div class="card"><div class="card-head"><h3>${L("charges")}</h3><span class="hint">Tap to add</span></div>
        <div class="chips">${chargeProducts.map((p) => `<button class="chip" data-prod="${p.id}">${icon(p.name.startsWith("Transport") ? "truck" : p.name.startsWith("Install") ? "tools" : p.name.startsWith("Labour") ? "hammer" : "plus")} ${esc(p.name)}</button>`).join("")}</div></div>` : ""}
      <div class="section-title"><h2>${icon("cart")} In this estimate (${st.items.length})</h2></div>
      <div data-lines class="list"></div>`;
    box.querySelectorAll("[data-cat]").forEach((b) => b.addEventListener("click", () => {
      st.category = st.category === Number(b.dataset.cat) ? null : Number(b.dataset.cat); st.search = "";
      box.querySelector("[data-ps]").value = "";
      box.querySelectorAll("[data-cat]").forEach((x) => x.classList.toggle("on", Number(x.dataset.cat) === st.category));
      drawProducts();
      if (st.category) box.querySelector("[data-plist]").scrollIntoView({ behavior: scrollMode(), block: "nearest" });
    }));
    box.querySelector("[data-ps]").addEventListener("input", debounce((e) => { st.search = e.target.value; drawProducts(); }, 150));
    box.querySelectorAll(".chips [data-prod]").forEach((b) => b.addEventListener("click", () => openItemSheet({ product_id: Number(b.dataset.prod) })));
    drawProducts();
    drawLines();
  }

  function drawProducts() {
    const box = root.querySelector("[data-plist]");
    if (!box) return;
    const q = st.search.trim().toLowerCase();
    let list = [];
    const mk = (x) => String(x || "").toLowerCase().replace(/[^0-9a-z]/g, "");
    if (q) list = cat.products.filter((p) => `${p.name} ${p.name_ta || ""} ${p.model_no || ""} ${p.subcategory || ""} ${C[p.category_id]?.name}`.toLowerCase().includes(q) || (p.model_no && mk(q).length >= 2 && mk(p.model_no).includes(mk(q))));
    else if (st.category) list = cat.products.filter((p) => p.category_id === st.category);
    if (!q && !st.category) { box.innerHTML = `<div class="hint">${icon("info")} Tap a category above, or search, or press the ${icon("mic")} button and speak.</div>`; return; }
    if (!list.length) { box.innerHTML = emptyHTML("search", "No product found", "Try another word."); return; }
    const groups = {};
    list.forEach((p) => (groups[p.subcategory || ""] = groups[p.subcategory || ""] || []).push(p));
    box.innerHTML = Object.entries(groups).map(([g, ps]) => `${g ? `<div class="label" style="margin:10px 0 8px">${esc(g)}</div>` : ""}<div class="prod-grid">${ps.map((p) => `
      <button class="prod-btn ${p.price_set ? "" : "noprice"}" data-prod="${p.id}"><b>${esc(p.name)}</b><small class="ta" lang="ta">${esc(p.name_ta || "")}</small>
        ${p.model_no ? `<span class="pmeta">Model ${esc(p.model_no)}</span>` : ""}<span class="pmeta">${priceLabel(p)}${p.variants.length ? ` · ${p.variants.length} options` : ""}</span></button>`).join("")}</div>`).join("");
    box.querySelectorAll("[data-prod]").forEach((b) => b.addEventListener("click", () => openItemSheet({ product_id: Number(b.dataset.prod) })));
  }

  function priceLabel(p) {
    if (!p.price_set) return `<span class="badge open">Price not set</span>`;
    const u = BASIS[p.pricing_basis] || p.unit;
    if (p.variants.length) {
      const ps = p.variants.filter((v) => v.price_set).map((v) => (p.price_mode === "fixed" ? v.effective.price : v.effective.min_price)).filter((x) => x != null);
      return ps.length ? `from <span class="price-tag">${inr(Math.min(...ps))}</span>/${u}` : "";
    }
    return p.price_mode === "fixed" ? `<span class="price-tag">${inr(p.price)}</span>/${u}` : `<span class="price-tag">${inr(p.min_price)}–${inr(p.max_price)}</span>/${u}`;
  }

  function drawLines() {
    const box = root.querySelector("[data-lines]");
    if (!box) return;
    if (!st.items.length) { box.innerHTML = emptyHTML("cart", "No items yet", "Choose a category and tap a product to add it."); return; }
    const lineErr = st.previewError?.field?.match(/^items\.(\d+)\./);
    const errLine = lineErr ? Number(lineErr[1]) : null;
    box.innerHTML = st.items.map((it, i) => {
      const p = P[it.product_id];
      const pv = st.preview?.items?.[i];
      const v = p.variants.find((x) => x.id === it.variant_id);
      const desc = describeItem({ ...it, variant_name: v?.name, pricing_basis: p.pricing_basis });
      return `<div class="line ${errLine === i + 1 ? "err" : ""}"><span class="no">${i + 1}</span>
        <div><b>${esc(p.name)}</b><div class="desc">${esc(desc)}</div>
          <div class="small">${num(it.qty)} ${esc(p.unit)}${pv && p.pricing_basis !== "unit" ? ` = ${num(pv.measure)} ${BASIS[p.pricing_basis]}` : ""}${pv ? ` × ${inr(pv.rate)}${rateUnit(pv)} · GST ${num(pv.gst_rate)}%` : ""}</div>
          ${it.notes ? `<div class="small muted">Note: ${esc(it.notes)}</div>` : ""}
          ${errLine === i + 1 ? `<div class="field-error">${icon("alert")} ${esc(st.previewError.message)}</div>` : ""}</div>
        <div><div class="amt">${pv ? inr(pv.gross) : "—"}</div>
          <div class="acts"><button class="btn btn-sm" data-edit="${i}" aria-label="Change item">${icon("edit")}</button><button class="btn btn-sm btn-danger" data-rm="${i}" aria-label="Remove item">${icon("trash")}</button></div></div></div>`;
    }).join("");
    box.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => openItemSheet(st.items[Number(b.dataset.edit)], Number(b.dataset.edit))));
    box.querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", async () => {
      const i = Number(b.dataset.rm);
      if (!(await confirmDialog({ title: "Remove item?", message: esc(P[st.items[i].product_id].name), ok: "Remove", danger: true }))) return;
      st.items.splice(i, 1); touch(); refresh(); drawItems(); drawBar();
    }));
  }

  // ------------------------------------------------------------ item configuration sheet
  function openItemSheet(item, index = null, queue = []) {
    const p = P[item.product_id];
    if (!p) return;
    if (!p.price_set && !isAdmin()) { toast(`Price for ${p.name} is not set yet. Please ask the admin.`, "err"); return; }
    const it = { qty: 1, specs: {}, notes: "", ...JSON.parse(JSON.stringify(item)) };
    const basis = p.pricing_basis;
    const sizes = p.options?.sizes || [];
    if (basis === "sqft" && it.length == null && sizes.length) { it.length = sizes[0][0]; it.width = sizes[0][1]; }
    // a common size to start from (editable), so a line never fails for an empty measurement
    if (basis === "cft" && it.length == null) { it.length = 8; it.width = 6; it.thickness = 2; }
    if (basis === "rft" && it.length == null) it.length = 7;
    if (p.variants.length === 1 && !it.variant_id) it.variant_id = p.variants[0].id;
    const optKeys = Object.keys(p.options || {}).filter((k) => k !== "sizes");
    const rangeMode = p.price_mode === "range";
    const m = modal({
      title: `${esc(p.name)} <small class="ta" lang="ta" style="display:inline">${esc(p.name_ta || "")}</small>`, size: "wide",
      body: `<div class="stack" data-sheet>
        ${p.variants.length ? `<div class="field" data-field="variant_id"><label class="req">Type / thickness</label><div class="chips">${p.variants.map((v) => `<button type="button" class="chip ${v.id === it.variant_id ? "on" : ""}" data-var="${v.id}" ${!v.price_set && !isAdmin() ? "disabled title='Price not set'" : ""}>${esc(v.name)}${v.price_set ? `<span class="tiny" style="opacity:.8">${inr(p.price_mode === "fixed" ? v.effective.price : v.effective.min_price)}</span>` : ""}</button>`).join("")}</div><div class="field-error" hidden></div></div>` : ""}
        ${basis === "sqft" ? `<div class="field"><label>Size (feet)</label><div class="chips">${sizes.map(([a, b]) => `<button type="button" class="chip" data-size="${a}x${b}">${num(a)} × ${num(b)}</button>`).join("")}<button type="button" class="chip" data-size="custom">Custom</button></div></div>
          <div class="form-grid">${field({ name: "length", label: "Length (ft)", type: "number", value: it.length ?? "", inputmode: "decimal", required: true })}${field({ name: "width", label: "Width (ft)", type: "number", value: it.width ?? "", inputmode: "decimal", required: true })}</div>` : ""}
        ${basis === "cft" ? `<div class="form-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">${field({ name: "length", label: "Length (ft)", type: "number", value: it.length ?? "", inputmode: "decimal", required: true })}${field({ name: "width", label: "Width (inch)", type: "number", value: it.width ?? "", inputmode: "decimal", required: true })}${field({ name: "thickness", label: "Thickness (inch)", type: "number", value: it.thickness ?? "", inputmode: "decimal", required: true })}</div><div class="hint">Cu.ft per piece = Length(ft) × Width(in) × Thickness(in) ÷ 144</div>` : ""}
        ${basis === "rft" ? field({ name: "length", label: "Length of each piece (ft)", type: "number", value: it.length ?? "", inputmode: "decimal", required: true }) : ""}
        ${optKeys.map((k) => `<div class="field"><label>${esc(k)}</label><div class="chips" data-opt="${esc(k)}">${p.options[k].map((v) => `<button type="button" class="chip sm ${it.specs[k] === v ? "on" : ""}" data-ov="${esc(v)}">${esc(v)}</button>`).join("")}</div></div>`).join("")}
        <div class="field" data-field="qty"><label class="req">${L("quantity")} (${esc(p.unit)})</label>
          <div class="stepper"><button type="button" class="btn" data-q="-1" aria-label="Less">${icon("minus")}</button><input class="input" name="qty" type="number" inputmode="decimal" min="0" step="any" value="${it.qty}"><button type="button" class="btn" data-q="1" aria-label="More">${icon("plus")}</button></div>
          <div class="chips" style="margin-top:8px">${[1, 2, 5, 10, 20, 50].map((n) => `<button type="button" class="chip sm" data-qset="${n}">${n}</button>`).join("")}</div><div class="field-error" hidden></div></div>
        <div data-ratebox></div>
        ${field({ name: "notes", label: "Notes for this item", value: it.notes, placeholder: "e.g. cut into 4 pieces, edge banding…" })}
        <div class="card" style="background:var(--surface-2);box-shadow:none" data-calc></div>
      </div>`,
      foot: `<button class="btn" data-close>${icon("x")} Cancel</button><button class="btn btn-primary btn-lg" data-ok>${icon("check")} ${index === null ? "Add to estimate" : "Update item"}</button>`,
    });
    const el = m.el;
    const inp = (n) => el.querySelector(`[name=${n}]`);
    const effPrice = () => {
      const v = p.variants.find((x) => x.id === it.variant_id);
      return v ? v.effective : { price: p.price, min_price: p.min_price, max_price: p.max_price };
    };
    function drawRate() {
      const e = effPrice();
      const u = BASIS[basis] || p.unit;
      const box = el.querySelector("[data-ratebox]");
      if (isAdmin() || rangeMode) {
        const def = it.rate ?? (e.price ?? e.max_price ?? "");
        const hint = rangeMode && e.min_price != null ? `Allowed: ${inr(e.min_price)} to ${inr(e.max_price)} per ${u}` : isAdmin() ? `List price: ${e.price != null ? inr(e.price) : "not set"} per ${u} (admin can change)` : "";
        box.innerHTML = field({ name: "rate", label: `${p.kind === "service" && basis === "unit" ? "Amount / rate" : "Rate"} (₹ per ${u})`, type: "number", value: def, inputmode: "decimal", hint, required: true });
        inp("rate").addEventListener("input", () => { it.rate = inp("rate").value; calc(); });
        if (it.rate == null) it.rate = def;
      } else {
        box.innerHTML = `<div class="field"><label>Rate (fixed by admin)</label><div class="input" style="display:flex;align-items:center;background:var(--surface-2)">${e.price != null ? `${inr(e.price)} per ${esc(u)}` : "Not set"} ${icon("lock", "faint")}</div></div>`;
        it.rate = null;
      }
    }
    function measure() {
      const q = Number(inp("qty").value || 0);
      const L = Number(inp("length")?.value || 0), W = Number(inp("width")?.value || 0), T = Number(inp("thickness")?.value || 0);
      if (basis === "sqft") return L * W * q;
      if (basis === "cft") return (L * W * T / 144) * q;
      if (basis === "rft") return L * q;
      return q;
    }
    function calc() {
      const e = effPrice();
      const rate = isAdmin() || rangeMode ? Number(inp("rate")?.value || 0) : Number(e.price || 0);
      const ms = Math.round(measure() * 1000) / 1000;
      const amount = Math.round(ms * rate * 100) / 100;
      const u = BASIS[basis];
      el.querySelector("[data-calc]").innerHTML = `<div style="display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap">
        <div class="small">${u ? `${num(inp("qty").value)} ${esc(p.unit)} = <b>${num(ms)} ${u}</b> × ` : `${num(ms)} ${esc(p.unit)} × `}${inr(rate)}</div>
        <div style="font-size:1.35rem;font-weight:800" class="mono">${inr(amount)}</div></div><div class="tiny muted">+ GST ${num(p.gst_rate)}% (added in the total)</div>`;
    }
    el.querySelectorAll("[data-var]").forEach((b) => b.addEventListener("click", () => {
      it.variant_id = Number(b.dataset.var);
      el.querySelectorAll("[data-var]").forEach((x) => x.classList.toggle("on", x === b));
      if (!isAdmin()) it.rate = null;
      drawRate(); calc();
    }));
    el.querySelectorAll("[data-size]").forEach((b) => {
      const on = () => b.dataset.size !== "custom" && b.dataset.size === `${Number(inp("length").value)}x${Number(inp("width").value)}`;
      b.classList.toggle("on", on());
      b.addEventListener("click", () => {
        if (b.dataset.size === "custom") { inp("length").value = ""; inp("width").value = ""; inp("length").focus(); }
        else { const [a, w] = b.dataset.size.split("x"); inp("length").value = a; inp("width").value = w; }
        el.querySelectorAll("[data-size]").forEach((x) => x.classList.toggle("on", x === b));
        calc();
      });
    });
    el.querySelectorAll("[data-opt]").forEach((g) => g.querySelectorAll("[data-ov]").forEach((b) => b.addEventListener("click", () => {
      const k = g.dataset.opt;
      if (it.specs[k] === b.dataset.ov) { delete it.specs[k]; b.classList.remove("on"); }
      else { it.specs[k] = b.dataset.ov; g.querySelectorAll("[data-ov]").forEach((x) => x.classList.toggle("on", x === b)); }
    })));
    el.querySelectorAll("[data-q]").forEach((b) => b.addEventListener("click", () => { inp("qty").value = Math.max(0, Number(inp("qty").value || 0) + Number(b.dataset.q)); calc(); }));
    el.querySelectorAll("[data-qset]").forEach((b) => b.addEventListener("click", () => { inp("qty").value = b.dataset.qset; calc(); }));
    el.querySelectorAll("input").forEach((x) => x.addEventListener("input", calc));
    drawRate(); calc();

    el.querySelector("[data-ok]").addEventListener("click", () => {
      clearErrors(el);
      const out = { _k: it._k || uid(), product_id: p.id, variant_id: it.variant_id || null, qty: Number(inp("qty").value), specs: it.specs, notes: inp("notes").value.trim() };
      if (p.variants.length && !out.variant_id) { setFieldError(el, "variant_id", "Choose one option"); return; }
      for (const n of ["length", "width", "thickness"]) {
        if (inp(n)) { const v = Number(inp(n).value); if (!(v > 0)) { setFieldError(el, n, "Enter a size more than 0"); return; } out[n] = v; }
      }
      if (!(out.qty > 0)) { setFieldError(el, "qty", "Quantity must be more than 0"); return; }
      if (inp("rate")) {
        const r = Number(inp("rate").value);
        const e = effPrice();
        if (!(r > 0)) { setFieldError(el, "rate", "Enter the rate"); return; }
        if (rangeMode && !isAdmin() && (r < e.min_price || r > e.max_price)) { setFieldError(el, "rate", `Rate must be between ${inr(e.min_price)} and ${inr(e.max_price)}`); return; }
        out.rate = r;
      }
      if (index === null) st.items.push(out); else st.items[index] = out;
      touch();
      m.close();
      toast(index === null ? `${p.name} added` : "Item updated", "ok");
      refresh();
      if (st.step === 2) drawItems();
      drawBar();
      if (queue.length) { const [next, ...rest] = queue; setTimeout(() => openItemSheet(next, null, rest), 150); }
    });
  }

  // ------------------------------------------------------------ step 3: review
  function drawReview() {
    const box = root.querySelector('[data-s="3"]');
    const c = st.customer;
    const states = store.meta.states.map((s) => [s.code, `${s.name} (${s.code})`]);
    const canDisc = can("perm_discount");
    box.innerHTML = `
      <div class="grid g2" style="align-items:start">
        <div class="stack">
          <div class="card"><div class="card-head"><h3>${icon("user")} ${esc(c.name)}</h3><button class="btn btn-sm" data-go1>${icon("edit")} Change</button></div>
            <div class="form-grid">
              ${field({ name: "estimate_date", label: "Estimate date", type: "date", value: st.estimate_date, attrs: "data-nohelper" })}
              ${field({ name: "valid_until", label: "Valid until", type: "date", value: st.valid_until, attrs: "data-nohelper" })}
              ${field({ name: "place_state_code", label: "Place of supply (delivery state)", type: "select", value: st.place_state_code || c.state_code, options: states, full: true, hint: "Tamil Nadu = CGST + SGST. Other states = IGST." })}
              ${field({ name: "billing_address", label: "Billing address", type: "textarea", value: st.billing_address })}
              ${field({ name: "delivery_address", label: "Delivery / site address", type: "textarea", value: st.delivery_address, placeholder: "Same as billing" })}
            </div></div>
          <div class="card">
            ${canDisc ? `<div class="field" data-field="discount_value"><label>${L("discount")} ${!isAdmin() ? `<span class="hint">(max ${num(store.user.max_discount_pct)}%)</span>` : ""}</label>
              <div class="chips" data-dt>${[["none", "No discount"], ["percent", "%"], ["amount", "₹ amount"]].map(([v, l]) => `<button type="button" class="chip ${st.discount_type === v ? "on" : ""}" data-v="${v}">${l}</button>`).join("")}</div>
              <input class="input" name="discount_value" type="number" inputmode="decimal" min="0" step="any" value="${esc(st.discount_value)}" ${st.discount_type === "none" ? "hidden" : ""} style="margin-top:8px" placeholder="${st.discount_type === "percent" ? "e.g. 5" : "e.g. 500"}"><div class="field-error" hidden></div></div>` : `<div class="hint">${icon("lock")} Discount needs admin permission.</div>`}
            <div style="margin-top:14px">${field({ name: "notes", label: "Notes (printed on the estimate)", labelTa: "குறிப்புகள்", type: "textarea", value: st.notes })}</div>
          </div>
        </div>
        <div class="card" data-sum></div>
      </div>`;
    box.querySelector("[data-go1]").addEventListener("click", () => go(1));
    const bindVal = (n, key) => box.querySelector(`[name=${n}]`)?.addEventListener("input", (e) => { st[key] = e.target.value; touch(); if (["place_state_code", "discount_value"].includes(key)) refresh(); });
    ["estimate_date", "valid_until", "billing_address", "delivery_address", "notes", "discount_value"].forEach((n) => bindVal(n, n));
    box.querySelector("[name=place_state_code]").addEventListener("change", (e) => { st.place_state_code = e.target.value; touch(); refresh(); });
    box.querySelectorAll("[data-dt] [data-v]").forEach((b) => b.addEventListener("click", () => {
      st.discount_type = b.dataset.v;
      box.querySelectorAll("[data-dt] [data-v]").forEach((x) => x.classList.toggle("on", x === b));
      const inpEl = box.querySelector("[name=discount_value]");
      inpEl.hidden = st.discount_type === "none";
      if (st.discount_type === "none") { st.discount_value = ""; inpEl.value = ""; } else inpEl.focus();
      touch(); refresh();
    }));
    drawSummary();
  }

  function drawSummary() {
    const box = root.querySelector("[data-sum]");
    if (!box) return;
    const p = st.preview;
    if (st.previewError) { box.innerHTML = `<div class="error-box">${icon("alert")} ${esc(st.previewError.message)}</div>`; return; }
    if (!p) { box.innerHTML = `<div class="skeleton" style="height:260px"></div>`; return; }
    box.innerHTML = `<div class="card-head"><h3>${icon("receipt")} Summary</h3><button class="btn btn-sm" data-go2>${icon("edit")} Items</button></div>
      <div class="list" style="gap:6px;margin-bottom:14px">${p.items.map((it) => `<div style="display:flex;justify-content:space-between;gap:10px" class="small"><span>${it.line_no}. ${esc(it.name)}${it.variant_name ? " · " + esc(it.variant_name) : ""} <span class="muted">× ${num(it.qty)} ${esc(it.unit)}</span></span><b class="mono">${inr(it.gross)}</b></div>`).join("")}</div>
      ${totalsHTML({ ...p.totals, supply_type: p.supply_type })}
      ${taxTableHTML(p.tax_summary, p.supply_type)}
      <div class="hint" style="margin-top:10px">${p.supply_type === "intra" ? "Intra-state supply: CGST + SGST" : `Inter-state supply to ${esc(p.place_state)}: IGST`}</div>`;
    box.querySelector("[data-go2]").addEventListener("click", () => go(2));
  }

  // ------------------------------------------------------------ preview & save
  function payload() {
    return {
      customer_id: st.customer?.id, items: st.items.map(({ _k, ...x }) => x), discount_type: st.discount_type,
      discount_value: st.discount_type === "none" ? 0 : st.discount_value || 0, place_state_code: st.place_state_code,
      estimate_date: st.estimate_date, valid_until: st.valid_until, billing_address: st.billing_address,
      delivery_address: st.delivery_address, notes: st.notes, client_token: st.client_token,
    };
  }
  let seq = 0;
  const refresh = debounce(async () => {
    if (!st.customer || !st.items.length) { st.preview = null; st.previewError = null; drawBar(); return; }
    const my = ++seq;
    try {
      const r = await api.post("/api/calc", payload());
      if (my !== seq) return;
      st.preview = r; st.previewError = null;
    } catch (e) {
      if (my !== seq) return;
      st.preview = null; st.previewError = { message: e.message, field: e.field };
    }
    drawBar();
    if (st.step === 2) drawLines();
    if (st.step === 3) drawSummary();
  }, 250);

  async function save(btn, makeBill) {
    clearErrors(root);
    if (st.discount_type !== "none" && !(Number(st.discount_value) > 0)) { toast("Enter the discount value or choose ‘No discount’", "err"); return; }
    await busy(btn, async () => {
      try {
        const r = isEdit ? await api.put(`/api/estimates/${params.id}`, payload()) : await api.post("/api/estimates", payload());
        const est = r.estimate;
        dirty = false;
        toast(`${isEdit ? "Saved" : "Estimate saved"} · ${est.number}`, "ok");
        if (makeBill) {
          const inv = await openConvertDialog(est);
          location.hash = inv ? `#/invoices/${inv.id}` : `#/estimates/${est.id}`;
        } else location.hash = `#/estimates/${est.id}`;
      } catch (e) {
        if (e.field?.startsWith("items.")) { go(2); toast(e.message, "err"); }
        else showError(root, e);
      }
    });
  }

  // ------------------------------------------------------------ assistant
  async function applyAssistant(r) {
    const c = r.customer || {};
    if (r.customer_id) {
      try { const found = (await api.get(`/api/customers/${r.customer_id}`)).customer; setCustomer(found); toast(`Customer: ${found.name} (${found.code})`, "ok"); }
      catch (e) { showError(root, e); }
    } else if (c.phone || c.name) {
      let found = null;
      if (c.phone) {
        try {
          const lk = (await api.get("/api/customers/lookup" + qs({ phone: c.phone }))).customer;
          if (lk) found = (await api.get(`/api/customers/${lk.id}`)).customer;
        } catch {}
      }
      if (found) { setCustomer(found); toast(`Customer: ${found.name}`, "ok"); }
      else if (!st.customer || c.phone) {
        // estimates are only for existing customers; new ones are added in the Customers section
        toast(`“${c.name || c.phone}” is not a customer yet. Tap Add new customer to add them.`, "err");
      }
    }
    const incomplete = [];
    for (const it of r.items || []) {
      const p = P[it.product_id];
      if (!p) continue;
      const item = { _k: uid(), product_id: p.id, variant_id: it.variant_id || null, qty: it.qty || 1, length: it.length, width: it.width, thickness: it.thickness, specs: it.specs || {}, notes: "" };
      if (it.rate != null && (isAdmin() || p.price_mode === "range")) item.rate = it.rate;
      const needsDims = (p.pricing_basis === "sqft" && !(item.length && item.width)) || (p.pricing_basis === "cft" && !(item.length && item.width && item.thickness)) || (p.pricing_basis === "rft" && !item.length);
      if ((p.variants.length && !item.variant_id) || needsDims || (p.price_mode === "range" && item.rate == null && !p.price)) incomplete.push(item);
      else st.items.push(item);
    }
    if (r.discount && can("perm_discount")) { st.discount_type = r.discount.type; st.discount_value = r.discount.value; }
    if (r.notes) st.notes = [st.notes, r.notes].filter(Boolean).join("\n");
    touch(); refresh();
    if (!st.customer) go(1);
    else go(st.items.length || incomplete.length ? 2 : 1);
    if (incomplete.length) { toast("Please complete the highlighted details", ""); const [first, ...rest] = incomplete; openItemSheet(first, null, rest); }
  }

  const pending = takePending();
  if (pending) setTimeout(() => applyAssistant(pending), 50);
  if (st.customer && st.items.length) refresh();
  go(st.step);
}
