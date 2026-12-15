// Product Designs: a picture gallery of every product, to show customers what the shop has.
// Shows NO prices while choosing: the customer picks designs (type, size, finish, quantity) into a list,
// and the rates appear only at the end, in the price summary.
import { icon } from "../icons.js";
import { loadCatalog } from "../app.js";
import { colourBg, productArt } from "../productart.js";
import { api } from "../api.js";
import { confirmDialog, describeItem, esc, inr, modal, qtyText, rateUnit, toast } from "../ui.js";
import { totalsHTML } from "./docs_common.js";
import { animatedList, listHtml } from "../animatedlist.js";

const num = (n) => String(Math.round(Number(n) * 100) / 100);
const sizeText = ([a, b]) => `${num(a)} × ${num(b)} ft`;
const COLOUR_KEYS = /^(colour|color|finish|film|glass)$/i;

export async function render(ctx) {
  const { root } = ctx;
  const cat = await loadCatalog(true);
  if (!root.isConnected) return; // the person already moved to another page while this one was loading
  // goods only: services and charges (cutting, transport, labour …) have no design to show
  const cats = cat.categories.filter((c) => c.kind !== "service");
  const catOf = new Map(cats.map((c) => [c.id, c]));
  const products = cat.products.filter((p) => catOf.has(p.category_id));
  let chosen = "", sub = "", query = "";

  root.innerHTML = `
    <div class="design-tools">
      <div class="field design-search"><label for="pd-q" class="sr-only">Search designs</label>
        <input class="input" id="pd-q" type="search" placeholder="Search a design… (e.g. flush door, ply)" autocomplete="off"></div>
    </div>
    <div data-designs></div>
    <div class="design-picks" data-picks hidden>
      <span class="design-picks-count">${icon("list")}<span data-picks-n></span></span>
      <button type="button" class="btn btn-sm btn-ghost" data-picks-clear>${icon("trash")} Clear</button>
      <button type="button" class="btn btn-primary" data-picks-show>${icon("rupee")} Price summary</button>
    </div>`;

  const box = root.querySelector("[data-designs]");
  const summary = (p) => {
    const bits = [];
    if (p.variants.length) bits.push(`${p.variants.length} type${p.variants.length === 1 ? "" : "s"}`);
    if (p.options?.sizes?.length) bits.push(`${p.options.sizes.length} size${p.options.sizes.length === 1 ? "" : "s"}`);
    const fin = Object.entries(p.options || {}).find(([k, v]) => k !== "sizes" && COLOUR_KEYS.test(k) && Array.isArray(v));
    if (fin) bits.push(`${fin[1].length} ${fin[0].toLowerCase()}${fin[1].length === 1 ? "" : "s"}`);
    return bits.join(" · ");
  };
  const card = (p) => `
    <button type="button" class="pick design-card" data-p="${p.id}" aria-label="${esc(p.name)} — see details">
      <span class="pick-img">${productArt(p, catOf.get(p.category_id))}</span>
      <span class="pick-label">${esc(p.name)}</span>
      ${p.name_ta ? `<span class="pick-ta" lang="ta">${esc(p.name_ta)}</span>` : ""}
      ${summary(p) ? `<span class="design-meta">${esc(summary(p))}</span>` : ""}
    </button>`;

  // the products of one type under their sub-topics (Hardwood / Softwood, Plywood / MDF …), in catalogue order
  const subTopics = (list) => {
    const by = new Map();
    for (const p of list) {
      const sub = String(p.subcategory || "").trim() || "Other";
      if (!by.has(sub)) by.set(sub, []);
      by.get(sub).push(p);
    }
    return [...by.entries()];
  };

  // a kind tile (Hardwood, Softwood …): a big picture, its name, how many designs, and small pictures of what is inside
  const plural = (n) => `${n} design${n === 1 ? "" : "s"}`;
  // one row of a type's animated list: a picture of the kind, its name, what is inside, and how many designs
  const kindRow = (c, sub, items) => ({
    lead: productArt(items[0], c),
    title: sub,
    description: items.map((p) => p.name).join(", "),
    meta: `<span class="alist-count">${plural(items.length)}</span>${icon("right")}`,
    attrs: `data-go-cat="${c.id}" data-go-sub="${esc(sub)}" aria-label="${esc(sub)}: ${plural(items.length)}"`,
  });
  // a type's heading, always two lines so the lists below line up: the name, then the Tamil name and the count
  const head = (c, n) => `
    <div class="design-headrow">
      <h2 class="design-head" title="${esc(c.name)}">${esc(c.name)}</h2>
      <div class="design-headsub">${c.name_ta ? `<span lang="ta">${esc(c.name_ta)}</span><span aria-hidden="true">·</span>` : ""}<span>${plural(n)}</span></div>
    </div>`;
  const empty = `<div class="empty">${icon("search")}<h3>No design found</h3><p class="small">Try another word, or clear the search.</p></div>`;

  function draw() {
    const q = query.trim().toLowerCase();
    const inCat = (c) => products.filter((p) => p.category_id === c.id);
    if (q) {
      // searching: show the matching designs straight away, under their type and sub-topic
      const match = (p) => [p.name, p.name_ta, p.subcategory, p.model_no, p.keywords, catOf.get(p.category_id)?.name]
        .some((x) => String(x || "").toLowerCase().includes(q));
      const groups = cats.map((c) => [c, inCat(c).filter(match)]).filter(([, list]) => list.length);
      box.innerHTML = groups.length ? groups.map(([c, list]) => `
        <section class="design-group">${head(c, list.length)}
          ${subTopics(list).map(([sub, items]) => `
            <div class="design-sub">
              <h3 class="design-subhead">${esc(sub)} <span class="tiny muted">${items.length}</span></h3>
              <div class="pick-grid design-grid">${items.map(card).join("")}</div>
            </div>`).join("")}
        </section>`).join("") : empty;
    } else if (chosen && sub) {
      // step 3: the designs of one sub-topic (Timber › Hardwood → Mahogany, Red Meranti …)
      const c = catOf.get(Number(chosen));
      const items = inCat(c).filter((p) => (String(p.subcategory || "").trim() || "Other") === sub);
      box.innerHTML = `
        <div class="design-crumbs">
          <button type="button" class="btn btn-sm btn-ghost" data-back>${icon("back")} Back</button>
          <nav class="small" aria-label="You are here"><a href="#" data-crumb-cat>${esc(c.name)}</a> <span class="muted">›</span> ${esc(sub)}</nav>
        </div>
        <div class="design-kindhead">
          <span class="design-kindhead-art">${items[0] ? productArt(items[0], c) : ""}</span>
          <div><h2>${esc(sub)}</h2><p>${plural(items.length)} in ${esc(c.name)}. Tap a design to see its types, sizes and finishes.</p></div>
        </div>
        ${items.length ? `<div class="pick-grid design-grid">${items.map(card).join("")}</div>` : empty}`;
      const up = (e) => {
        e.preventDefault(); const from = chosen; chosen = ""; sub = ""; draw();
        box.querySelector(`[data-cat-sec="${from}"]`)?.scrollIntoView({ block: "start" });
      };
      box.querySelector("[data-back]").addEventListener("click", up);
      box.querySelector("[data-crumb-cat]").addEventListener("click", up);
    } else {
      // steps 1–2: each type is an animated list of its kinds (Timber → Hardwood, Softwood); choose one to see its designs
      const shown = cats.map((c) => [c, inCat(c)]).filter(([, list]) => list.length);
      // every box ends with a "Create new product" row (it stretches to fill a box that has fewer kinds)
      const newLink = (c) => `#/admin/products/0?cat=${c.id}&from=designs`;
      const newRow = (c) => ({
        cls: "alist-new", lead: `<span class="alist-plus">${icon("plus")}</span>`, title: "Create new product",
        description: `Add a new product to ${c.name}`, meta: icon("right"),
        attrs: `data-href="${newLink(c)}" aria-label="Create new product in ${esc(c.name)}"`,
      });
      box.innerHTML = `<div class="design-lists">${shown.map(([c, list], i) => `
        <section class="design-group design-rise" style="--i:${i}" data-cat-sec="${c.id}">${head(c, list.length)}
          ${listHtml([...subTopics(list).map(([s, items]) => kindRow(c, s, items)),
            newRow(c)], c.name)}
        </section>`).join("")}</div>` ;
      if (!box.querySelector(".design-group")) box.innerHTML = empty;
      // each type's list rises from below into place (0.6 s) every time this page is shown
      box.querySelectorAll(".alist").forEach((l) => animatedList(l, {
        entrance: false,
        onChoose: (it) => {
          if (it.dataset.href) { location.hash = it.dataset.href; return; }
          chosen = it.dataset.goCat; sub = it.dataset.goSub;
          draw();
          root.querySelector(".design-tools")?.scrollIntoView({ block: "start", behavior: "smooth" });
        },
      }));
    }
    box.querySelectorAll("[data-p]").forEach((b) => b.addEventListener("click", () => openDesign(products.find((p) => p.id === Number(b.dataset.p)))));
  }

  function openDesign(p) {
    if (!p) return;
    const c = catOf.get(p.category_id);
    const optRows = Object.entries(p.options || {}).filter(([k, v]) => k !== "sizes" && Array.isArray(v) && v.length);
    const chip = (k, v) => {
      const bg = COLOUR_KEYS.test(k) ? colourBg(v) : "";
      return `<span class="chip design-chip">${bg ? `<i class="design-swatch" style="background:${bg}"></i>` : ""}${esc(v)}</span>`;
    };
    // a finish / grade / colour the customer can choose: tap one, tap again to undo
    const optChip = (k, v) => {
      const bg = COLOUR_KEYS.test(k) ? colourBg(v) : "";
      return `<button type="button" class="chip design-chip design-opt" data-opt-k="${esc(k)}" data-opt-v="${esc(v)}" aria-pressed="false">${bg ? `<i class="design-swatch" style="background:${bg}"></i>` : ""}${esc(v)}</button>`;
    };
    const row = (label, items) => `<div class="design-row"><div class="design-row-label">${label}</div><div class="chips">${items}</div></div>`;
    const m = modal({
      title: `${esc(p.name)} ${p.name_ta ? `<small class="ta" lang="ta" style="display:inline">${esc(p.name_ta)}</small>` : ""}`, size: "wide",
      body: `<div class="design-detail">
        <div class="design-big">${productArt(p, c)}</div>
        <div class="stack">
          <div class="muted small">${esc(c?.name || "")}${p.subcategory && p.subcategory !== c?.name ? " · " + esc(p.subcategory) : ""}${p.model_no ? " · Model " + esc(p.model_no) : ""}</div>
          ${p.description ? `<p style="margin:0">${esc(p.description)}</p>` : ""}
          ${p.variants.length ? row("Type / thickness", p.variants.map((v) => chip("", v.name)).join("")) : ""}
          ${p.options?.sizes?.length ? row("Standard sizes", p.options.sizes.map((s) => chip("", sizeText(s))).join("") + `<span class="chip design-chip muted">Custom size</span>`) : ""}
          ${optRows.map(([k, v]) => row(`${esc(k)} <span class="tiny muted">tap to choose</span>`, v.map((x) => optChip(k, x)).join(""))).join("")}
          ${p.features ? `<div class="design-row"><div class="design-row-label">Features</div><div class="small">${esc(p.features)}</div></div>` : ""}
          ${pickFormHTML(p)}
        </div>
      </div>`,
      foot: `<button class="btn" data-close>${icon("x")} Close</button><button class="btn btn-primary" data-add>${icon("plus")} Add to list</button>`,
    });
    bindPickForm(m.el, p);
    m.el.querySelector("[data-add]").addEventListener("click", () => {
      const line = readPick(m.el, p);
      if (!line) return;
      picks.push(line); savePicks(); showPicks();
      m.close();
      toast(`${p.name} added to the list`, "ok");
    });
  }

  // ---------------------------------------------------------- choosing: type, size, finish, quantity (no price)
  function pickFormHTML(p) {
    const basis = p.pricing_basis, sizes = p.options?.sizes || [];
    const sel = (name, label, opts) => `<label class="field"><span class="label">${label}</span><select class="input" name="${name}">${opts}</select></label>`;
    const numIn = (name, label, value) => `<label class="field"><span class="label">${label}</span><input class="input" name="${name}" type="number" inputmode="decimal" min="0" step="any" value="${value}"></label>`;
    const sizeSelect = sizes.length && basis !== "cft"
      ? sel("size", basis === "rft" ? "Length" : "Size", sizes.map((sz, i) => `<option value="${i}">${sizeText(sz)}</option>`).join("") + (basis === "unit" ? `<option value="">No size</option>` : `<option value="custom">Custom size</option>`))
      : "";
    const std = sizes[0] || [];
    let dims = "";
    if (basis === "sqft") dims = `<div class="design-dims" data-custom ${sizes.length ? "hidden" : ""}>${numIn("length", "Length (feet)", std[0] ?? 7)}${numIn("width", "Width (feet)", std[1] ?? 3)}</div>`;
    if (basis === "rft") dims = `<div data-custom ${sizes.length ? "hidden" : ""}>${numIn("length", "Length (feet)", std[0] ?? 7)}</div>`;
    if (basis === "cft") dims = `<div class="design-dims">${numIn("length", "Length (feet)", 8)}${numIn("width", "Width (inches)", 6)}${numIn("thickness", "Thickness (inches)", 2)}</div>`;
    return `<form class="design-pick" data-pick>
      <h3>Customer's choice</h3>
      ${p.variants.length ? sel("variant_id", "Type / thickness", p.variants.map((v) => `<option value="${v.id}">${esc(v.name)}</option>`).join("")) : ""}
      ${sizeSelect}${dims}
      ${numIn("qty", `Quantity (${esc(p.unit || "nos")})`, 1)}
      <p class="small muted" style="margin:0">The rate shows in the price summary at the end.</p>
    </form>`;
  }
  function bindPickForm(el, p) {
    // Enter in a box adds the design, like the button
    el.querySelector("[data-pick]").addEventListener("submit", (e) => { e.preventDefault(); el.querySelector("[data-add]")?.click(); });
    el.querySelectorAll(".design-opt").forEach((b) => b.addEventListener("click", () => {
      const on = b.getAttribute("aria-pressed") !== "true";
      el.querySelectorAll(`.design-opt[data-opt-k="${CSS.escape(b.dataset.optK)}"]`).forEach((x) => x.setAttribute("aria-pressed", "false"));
      b.setAttribute("aria-pressed", String(on));
    }));
    const size = el.querySelector("[name=size]"), custom = el.querySelector("[data-custom]");
    if (!size || !custom) return;
    size.addEventListener("change", () => {
      custom.hidden = size.value !== "custom";
      const sz = p.options.sizes[Number(size.value)];
      if (sz) { const l = el.querySelector("[name=length]"), w = el.querySelector("[name=width]"); if (l) l.value = sz[0]; if (w) w.value = sz[1]; }
    });
  }
  function readPick(el, p) {
    const f = el.querySelector("[data-pick]");
    const val = (n) => f.querySelector(`[name="${n}"]`)?.value ?? "";
    const pos = (n, label) => {
      const v = Number(val(n));
      if (!(v > 0)) { toast(`Enter the ${label}`, "err"); f.querySelector(`[name="${n}"]`)?.focus(); throw 0; }
      return v;
    };
    try {
      const basis = p.pricing_basis, sizes = p.options?.sizes || [];
      const sizeIx = val("size"), std = sizes[Number(sizeIx)];
      const line = { product_id: p.id, variant_id: p.variants.length ? Number(val("variant_id")) : null, qty: pos("qty", "quantity"), specs: {}, notes: "" };
      if (basis === "sqft") { line.length = sizeIx !== "custom" && std ? std[0] : pos("length", "length"); line.width = sizeIx !== "custom" && std ? std[1] : pos("width", "width"); }
      if (basis === "rft") line.length = sizeIx !== "custom" && std ? std[0] : pos("length", "length");
      if (basis === "cft") { line.length = pos("length", "length"); line.width = pos("width", "width"); line.thickness = pos("thickness", "thickness"); }
      if (basis === "unit" && std) line.notes = `Size: ${sizeText(std)}`;
      el.querySelectorAll(".design-opt[aria-pressed=true]").forEach((b) => { line.specs[b.dataset.optK] = b.dataset.optV; });
      return line;
    } catch { return null; }
  }

  // ---------------------------------------------------------- the picked list and the price summary at the end
  const PICKS_KEY = "pd-picks";
  let picks = [];
  try { picks = JSON.parse(sessionStorage.getItem(PICKS_KEY) || "[]").filter((l) => products.some((p) => p.id === l.product_id)); } catch { picks = []; }
  const savePicks = () => { try { sessionStorage.setItem(PICKS_KEY, JSON.stringify(picks)); } catch { /* private mode: keep in memory */ } };
  const bar = root.querySelector("[data-picks]");
  function showPicks() {
    bar.hidden = !picks.length;
    bar.querySelector("[data-picks-n]").textContent = `${picks.length} product${picks.length === 1 ? "" : "s"} picked`;
  }
  bar.querySelector("[data-picks-clear]").addEventListener("click", async () => {
    if (!(await confirmDialog({ title: "Clear the list?", message: "All picked products will be removed.", ok: "Clear", danger: true }))) return;
    picks = []; savePicks(); showPicks();
  });
  bar.querySelector("[data-picks-show]").addEventListener("click", openSummary);

  function openSummary() {
    const m = modal({ title: "Price summary", size: "wide", body: `<div data-sum><div class="muted">Working out the prices…</div></div>`,
      foot: `<button class="btn" data-close>${icon("x")} Close</button>` });
    const body = m.el.querySelector("[data-sum]");
    const load = async () => {
      if (!picks.length) { body.innerHTML = `<div class="empty">${icon("list")}<h3>The list is empty</h3><p class="small">Open a design and tap “Add to list”.</p></div>`; return; }
      try {
        const r = await api.post("/api/calc", { items: picks });
        body.innerHTML = `
          <div class="table-wrap"><table class="table design-sum">
            <thead><tr><th>#</th><th>Product</th><th class="num">Quantity</th><th class="num">Rate</th><th class="num">Amount</th><th></th></tr></thead>
            <tbody>${r.items.map((it, i) => `<tr>
              <td>${i + 1}</td>
              <td><b>${esc(it.name)}</b>${describeItem(it) ? `<div class="small muted">${esc(describeItem(it))}</div>` : ""}${it.notes ? `<div class="small muted">${esc(it.notes)}</div>` : ""}</td>
              <td class="num" data-l="Quantity">${qtyText(it)}</td>
              <td class="num" data-l="Rate"><span>${inr(it.rate)}<span class="tiny muted">${esc(rateUnit(it))}</span></span></td>
              <td class="num" data-l="Amount"><b>${inr(it.gross)}</b></td>
              <td><button type="button" class="btn btn-ghost btn-icon" data-remove="${i}" aria-label="Remove ${esc(it.name)}">${icon("trash")}</button></td>
            </tr>`).join("")}</tbody>
          </table></div>
          <div class="design-sum-totals">${totalsHTML({ ...r.totals, supply_type: r.supply_type })}
            <div class="small muted" style="margin-top:6px">GST: ${r.supply_type === "intra" ? "CGST + SGST" : "IGST"} (${esc(r.place_state)})</div></div>`;
        body.querySelectorAll("[data-remove]").forEach((b) => b.addEventListener("click", () => {
          picks.splice(Number(b.dataset.remove), 1); savePicks(); showPicks(); load();
        }));
      } catch (e) {
        const n = Number((/^items\.(\d+)\./.exec(e.field || "") || [])[1]);
        body.innerHTML = `<div class="warn-box">${icon("alert")}<div>${esc(e.message || "Could not work out the prices.")}</div></div>
          ${n ? `<button type="button" class="btn" style="margin-top:10px" data-drop>${icon("trash")} Remove line ${n} and try again</button>` : ""}`;
        body.querySelector("[data-drop]")?.addEventListener("click", () => { picks.splice(n - 1, 1); savePicks(); showPicks(); load(); });
      }
    };
    load();
  }

  root.querySelector("#pd-q").addEventListener("input", (e) => { query = e.target.value; draw(); });
  draw();
  showPicks();
}
