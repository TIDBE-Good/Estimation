// Settings: company profiles (several companies, each with its own details, logo, numbering and colour theme),
// and the voice learning memory. Customers and products are shared by every company.
import { api } from "../api.js";
import { applyPalette, reloadMeta, switchCompany } from "../app.js";
import { icon } from "../icons.js";
import { busy, confirmDialog, digitAttrs, errToast, esc, field, formData, modal, setFieldError, showError, store, toast } from "../ui.js";
import { mountSender } from "./wa_sender.js";

// light-mode colours of each theme for the preview swatches: [main, accent, background, sidebar]
const SWATCH = {
  teak: ["#7A4E2D", "#B9802F", "#F6F0E6", "#2B2724"],
  ocean: ["#1F5F99", "#2A8FBF", "#EEF3F8", "#16212E"],
  forest: ["#2E6B45", "#8DA33A", "#EFF4EF", "#17231B"],
  royal: ["#5B3E96", "#C08A2E", "#F3F0F8", "#1E1730"],
  crimson: ["#9E2A2F", "#C9892E", "#F8F0EF", "#2A1A1B"],
  saffron: ["#B4570F", "#D9A21B", "#FBF3EA", "#2B1F14"],
  graphite: ["#37474F", "#00897B", "#F1F3F4", "#1C2327"],
};

export async function render(ctx) {
  const { root } = ctx;
  let editId = null; // company being edited (null = the active one)
  let goTo = ctx.query?.section;  // e.g. "whatsapp" from the Follow-ups page: scroll to that part once
  let data = null; // { companies, active_id, themes, settings, company_id, is_active }
  const savedPalette = () => store.meta?.settings?.theme || "teak";
  // a theme tried on the active company but not saved goes back when leaving the page
  ctx.onLeave(async () => { applyPalette(savedPalette()); return true; });

  async function load() {
    const [co, st] = await Promise.all([api.get("/api/admin/companies"),
      api.get(`/api/admin/settings${editId ? `?company=${editId}` : ""}`)]);
    data = { ...co, ...st };
    editId = st.company_id;
  }

  const logoUrl = (id) => `/api/logo?company=${id}&ts=${Date.now()}`;

  function draw() {
    const s = data.settings;
    const states = store.meta.states.map((x) => [x.name, `${x.name} (${x.code})`]);
    const many = data.companies.length > 1;
    const editing = data.companies.find((c) => c.id === data.company_id) || {};
    root.innerHTML = `
    <div class="card"><div style="display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:12px">
      <div style="flex:1;min-width:220px"><h3 style="margin:0 0 4px">${icon("building")} Companies <small class="ta muted" lang="ta">நிறுவனங்கள்</small></h3>
      <p class="muted" style="margin:0">Each company has its own name, logo, GST, bank, bill numbers and colour theme. Customers and products are shared.
        New estimates and bills are made under the <b>active</b> company. Tap a company to edit it.</p>
      ${data.locked ? `<p class="small" style="margin:8px 0 0">${icon("lock")} This installation is locked to the active company by the server setting <b>ACTIVE_COMPANY</b>.</p>` : ""}</div></div>
      <div class="co-grid">${data.companies.map((c) => `
        <button type="button" class="co-card ${c.id === data.company_id ? "editing" : ""}" data-edit="${c.id}" aria-pressed="${c.id === data.company_id}">
          <img src="${logoUrl(c.id)}" alt="">
          <span class="co-text"><b>${esc(c.name)}</b>
            <small><span class="co-dot" style="background:${(SWATCH[c.theme] || SWATCH.teak)[0]}"></span>${esc(themeLabel(c.theme))}${c.city ? ` · ${esc(c.city)}` : ""}</small>
            ${c.is_active ? `<span class="badge-active">${icon("check")} Active</span>` : ""}</span>
        </button>`).join("")}
        <button type="button" class="co-card co-add" data-add>${icon("plus")} Add company</button>
      </div></div>

    <div class="banner ${data.is_active ? "" : "warn"}" style="margin:16px 0 0;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      ${icon(data.is_active ? "check" : "info")}
      <span style="flex:1;min-width:200px">Editing <b>${esc(editing.name || s.company_name)}</b>${data.is_active ? " — the active company." : " — not active. Its details are used only after you make it active."}</span>
      ${data.is_active || data.locked ? "" : `<button type="button" class="btn btn-primary" data-activate>${icon("check")} Make active</button>`}
      ${many && !(data.locked && data.is_active) ? `<button type="button" class="btn btn-ghost co-delete" data-delete>${icon("trash")} Delete company</button>` : ""}
    </div>

    <form class="stack" novalidate style="margin-top:16px">
    <div class="card"><h3 style="margin-bottom:14px">${icon("building")} Company</h3><div class="form-grid">
      ${field({ name: "company_name", label: "Company name", value: s.company_name, required: true })}
      ${field({ name: "company_tagline", label: "Tagline", value: s.company_tagline })}
      ${field({ name: "address_line1", label: "Address line 1", value: s.address_line1 })}
      ${field({ name: "address_line2", label: "Address line 2", value: s.address_line2 })}
      ${field({ name: "city", label: "City", value: s.city })}
      ${field({ name: "pincode", label: "Pincode", value: s.pincode, attrs: digitAttrs("6") })}
      ${field({ name: "state", label: "State (decides CGST+SGST vs IGST)", type: "select", value: s.state, options: states })}
      ${field({ name: "phones", label: "Phone numbers", value: s.phones, placeholder: "98422 12578, 98422 12576", hint: "Numbers only. Separate two numbers with a comma.", attrs: digitAttrs("phones") })}
      ${field({ name: "whatsapp_number", label: "WhatsApp number", type: "tel", value: s.whatsapp_number, placeholder: "98422 12578", hint: "The shop's WhatsApp mobile. Follow-up messages to customers go from this number.", attrs: digitAttrs("phone") + ' maxlength="13"' })}
      ${field({ name: "email", label: "Email", value: s.email, type: "email" })}
      ${field({ name: "website", label: "Website", value: s.website })}
      ${field({ name: "gstin", label: "Company GSTIN", value: s.gstin, hint: "Printed on every bill. Must match the state." })}
      ${field({ name: "pan", label: "PAN", value: s.pan })}
    </div></div>
    <div class="card"><h3 style="margin-bottom:14px">${icon("upload")} Logo</h3>
      <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><img src="${logoUrl(data.company_id)}" alt="Logo" style="width:96px;height:96px;object-fit:contain;border-radius:14px;background:#fff;border:1px solid var(--border)" data-logo>
      <label class="btn">${icon("upload")} Upload PNG / JPG<input type="file" accept="image/png,image/jpeg" data-file hidden></label>
      ${s.has_logo ? `<button type="button" class="btn btn-ghost" data-resetlogo>${icon("undo")} Use default logo</button>` : `<span class="muted small">Using the default logo</span>`}</div>
      <p class="hint" style="margin:10px 0 0">Square PNG or JPG, under 2 MB. Printed on this company's estimates, bills and receipts.</p></div>
    <div class="card"><h3 style="margin-bottom:6px">${icon("palette")} Colour theme <small class="ta muted" lang="ta">வண்ணம்</small></h3>
      <p class="muted" style="margin:0 0 12px">Colours of the screens and the printed bills for this company. Light and dark mode both follow it.</p>
      <div class="theme-grid" role="radiogroup" aria-label="Colour theme">${data.themes.map((t) => {
        const [a, b, c, d] = SWATCH[t.key] || SWATCH.teak;
        return `<label class="theme-opt"><input type="radio" name="theme" value="${esc(t.key)}" ${s.theme === t.key ? "checked" : ""}>
          <span class="tick">${icon("check")}</span>
          <span class="theme-swatch"><i style="background:${a}"></i><i style="background:${b}"></i><i style="background:${c}"></i><i style="background:${d}"></i></span>
          <b>${esc(t.label)}</b><small class="ta" lang="ta">${esc(t.label_ta)}</small></label>`;
      }).join("")}</div></div>
    <div class="card"><h3 style="margin-bottom:14px">${icon("percent")} Tax, numbering & terms</h3><div class="form-grid">
      ${field({ name: "default_gst_rate", label: "Default GST % for new products", type: "select", value: s.default_gst_rate, options: ["0", "5", "12", "18", "28", "40"] })}
      <label class="check"><input type="checkbox" name="round_off" ${s.round_off === "1" ? "checked" : ""}> Round grand total to nearest rupee</label>
      ${field({ name: "estimate_prefix", label: "Estimate number prefix", value: s.estimate_prefix, hint: "e.g. EST → EST/26-27/0001" })}
      ${field({ name: "invoice_prefix", label: "Invoice number prefix", value: s.invoice_prefix, hint: "Each company has its own numbers; they restart every April" })}
      ${field({ name: "receipt_prefix", label: "Receipt number prefix", value: s.receipt_prefix })}
      ${field({ name: "customer_prefix", label: "Customer ID prefix", value: s.customer_prefix })}
      ${field({ name: "estimate_validity_days", label: "Estimate valid for (days)", type: "number", value: s.estimate_validity_days })}
      ${field({ name: "invoice_due_days", label: "Bill due after (days)", type: "number", value: s.invoice_due_days })}
      ${field({ name: "estimate_terms", label: "Estimate terms", type: "textarea", value: s.estimate_terms, full: true })}
      ${field({ name: "invoice_terms", label: "Invoice terms", type: "textarea", value: s.invoice_terms, full: true })}
      ${field({ name: "receipt_note", label: "Receipt note", value: s.receipt_note, full: true })}
    </div></div>
    <div class="card"><h3 style="margin-bottom:14px">${icon("wallet")} Bank & UPI (printed on bills)</h3><div class="form-grid">
      ${field({ name: "bank_name", label: "Bank name", value: s.bank_name })}${field({ name: "bank_branch", label: "Branch", value: s.bank_branch })}
      ${field({ name: "bank_account_name", label: "Account name", value: s.bank_account_name })}${field({ name: "bank_account_no", label: "Account number", value: s.bank_account_no })}
      ${field({ name: "bank_ifsc", label: "IFSC", value: s.bank_ifsc })}${field({ name: "upi_id", label: "UPI ID", value: s.upi_id })}
    </div></div>
    <div class="btn-row end"><button class="btn btn-primary btn-lg" type="submit">${icon("check")} Save ${esc(editing.name || "settings")}</button></div></form>
    <div class="card" style="margin-top:16px" id="whatsapp" data-wa-sender tabindex="-1"></div>
    <div class="card" style="margin-top:16px" data-voice-learning>
      <h3 style="margin-bottom:8px">${icon("mic")} Voice learning <small class="ta muted" lang="ta">குரல் கற்றல்</small></h3>
      <p class="muted" style="margin:0 0 10px">Every time someone corrects a misheard answer (English or Tamil), the voice assistant remembers it for the whole shop
        and uses it next time. It also learns your customer names and cities each day.</p>
      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><b data-learned>…</b>
        <button type="button" class="btn btn-danger" data-forget>${icon("trash")} Forget everything learned</button></div>
    </div>`;
    bind();
  }

  function themeLabel(key) { return (data.themes.find((t) => t.key === key) || {}).label || key; }

  async function reload(id = editId) {
    editId = id;
    await load();
    draw();
  }

  /** Sidebar name and logo follow the saved details of the active company. */
  async function refreshChrome() {
    await reloadMeta();
    const brand = document.querySelector(".brand b");
    if (brand) brand.textContent = store.meta.settings.company_name;
    document.querySelectorAll(".brand img, .mobile-brand").forEach((img) => { img.src = store.meta.settings.logo_url; });
  }

  function bind() {
    const form = root.querySelector("form");
    root.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => {
      const id = Number(b.dataset.edit);
      if (id === data.company_id) return;
      applyPalette(savedPalette());
      reload(id).catch((err) => showError(root, err));
    }));
    root.querySelector("[data-add]").addEventListener("click", addCompany);
    root.querySelector("[data-activate]")?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
      try { await switchCompany(data.company_id); } catch (err) { showError(root, err); }
      // switchCompany re-draws the whole app (and this page) as the new company
    }));
    root.querySelector("[data-delete]")?.addEventListener("click", () => deleteCompany());

    // live preview of a theme (only for the active company: the screens belong to it)
    form.querySelectorAll("[name=theme]").forEach((r) => r.addEventListener("change", () => {
      if (data.is_active) applyPalette(r.value);
    }));

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      busy(form.querySelector("[type=submit]"), async () => {
        try {
          const d = formData(form);
          d.round_off = d.round_off ? "1" : "0";
          const r = await api.put(`/api/admin/settings?company=${data.company_id}`, d);
          data.settings = r.settings;
          if (r.is_active) {
            Object.assign(store.meta.settings, r.settings);
            applyPalette(r.settings.theme);
          }
          await refreshChrome();
          toast(`${r.settings.company_name} saved`, "ok");
          await reload(data.company_id);
        } catch (err) { showError(form, err); }
      });
    });

    root.querySelector("[data-file]").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const fd = new FormData();
      fd.append("logo", f);
      try {
        await api.upload(`/api/admin/logo?company=${data.company_id}`, fd);
        toast("Logo updated", "ok");
        if (data.is_active) await refreshChrome();
        await reload(data.company_id);
      } catch (err) { showError(root, err); }
    });
    root.querySelector("[data-resetlogo]")?.addEventListener("click", async () => {
      try {
        await api.del(`/api/admin/logo?company=${data.company_id}`);
        toast("Default logo restored", "ok");
        if (data.is_active) await refreshChrome();
        await reload(data.company_id);
      } catch (err) { showError(root, err); }
    });

    const wa = root.querySelector("[data-wa-sender]");
    mountSender(wa);
    if (goTo === "whatsapp") {
      goTo = null;
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      requestAnimationFrame(() => {
        wa.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
        wa.focus({ preventScroll: true });
        wa.classList.add("card-flash");
        setTimeout(() => wa.classList.remove("card-flash"), 2200);
      });
    }

    const vbox = root.querySelector("[data-voice-learning]");
    const showLearned = () => api.get("/api/voice/memory").then((d) => {
      vbox.querySelector("[data-learned]").textContent = `${d.learned} correction${d.learned === 1 ? "" : "s"} learned · ${d.vocabulary.city.length} cities · ${d.vocabulary.name.length} recent customer names`;
    }).catch(() => { vbox.querySelector("[data-learned]").textContent = "Could not load"; });
    showLearned();
    vbox.querySelector("[data-forget]").addEventListener("click", async (e) => {
      if (!(await confirmDialog({ title: "Forget everything learned?", message: "The voice assistant will forget all corrections. Your customers and products are not affected.", ok: "Forget", danger: true }))) return;
      busy(e.currentTarget, async () => { const r = await api.del("/api/voice/memory"); toast(`Forgot ${r.forgotten} corrections`, "ok"); showLearned(); });
    });
  }

  /** Delete the company being edited, with everything it issued (after showing exactly what goes). */
  async function deleteCompany() {
    const cid = data.company_id;
    let u;
    try { u = await api.get(`/api/admin/companies/${cid}/usage`); } catch (err) { showError(root, err); return; }
    if (u.blocked) { errToast(new Error(u.blocked)); return; }
    const plural = (n, one, many) => `<b>${n}</b> ${n === 1 ? one : many}`;
    const docs = [u.estimates && plural(u.estimates, "estimate", "estimates"), u.invoices && plural(u.invoices, "bill (invoice)", "bills (invoices)"),
      u.receipts && plural(u.receipts, "payment receipt", "payment receipts")].filter(Boolean);
    const has = docs.length > 0;
    const others = data.companies.filter((c) => c.id !== cid);
    const m = modal({
      title: `${icon("trash")} Delete ${esc(u.name)}?`, size: "narrow",
      body: `<p style="margin-top:0">This removes the company <b>${esc(u.name)}</b> — its details, logo, colour theme and bill numbering.</p>
        ${has ? `<div class="banner warn co-del-warn">${icon("alert")}<div>It also <b>permanently deletes</b> everything issued under it:
            <ul>${docs.map((d) => `<li>${d}</li>`).join("")}</ul>
            with their payments, follow-ups and waiting WhatsApp messages. They leave the reports, GST figures and customer balances.</div></div>`
          : `<p class="muted">It has no estimates, bills or receipts.</p>`}
        <p class="small muted">Customers, products and prices are shared by all companies and are not touched.
          ${u.is_active ? ` <b>${esc(others[0]?.name || "Another company")}</b> becomes the active company.` : ""}
          ${has && u.backup ? " A backup copy of all data is saved first, in the <span class='kbd'>instance/backups</span> folder." : ""}</p>
        ${has ? field({ name: "confirm_name", label: `To confirm, type the company name: ${u.name}`, attrs: 'autocomplete="off" spellcheck="false"' }) : ""}`,
      foot: `<button class="btn" data-close>${icon("x")} Cancel</button><button class="btn btn-danger" data-ok ${has ? "disabled" : ""}>${icon("trash")} Delete company</button>`,
    });
    const ok = m.el.querySelector("[data-ok]");
    const input = m.el.querySelector("[name=confirm_name]");
    const same = () => !input || input.value.trim().toLocaleLowerCase() === u.name.trim().toLocaleLowerCase();
    input?.addEventListener("input", () => { ok.disabled = !same(); });
    input?.focus();
    ok.addEventListener("click", async () => {
      if (!same()) return;
      ok.disabled = true;
      try {
        const r = await api.del(`/api/admin/companies/${cid}`, { confirm_name: input ? input.value.trim() : "" });
        m.close(true);
        toast(`${u.name} deleted${has ? " with its estimates, bills and receipts" : ""}`, "ok");
        if (r.was_active) { await switchCompany(r.active_id); return; }   // the whole app now shows the next company
        await refreshChrome();
        await reload(null);
      } catch (err) {
        ok.disabled = false;
        if (err.field) setFieldError(m.el, err.field, err.message); else errToast(err);
      }
    });
  }

  function addCompany() {
    const themes = data.themes.map((t) => [t.key, t.label]);
    const m = modal({
      title: `${icon("building")} Add company`, size: "narrow",
      body: `<form class="stack" novalidate data-new>
        ${field({ name: "company_name", label: "Company name", required: true, placeholder: "e.g. Sri Murugan Timbers" })}
        ${field({ name: "copy_from", label: "Copy tax, numbering & terms from", type: "select", value: data.active_id, options: data.companies.map((c) => [c.id, c.name]) })}
        ${field({ name: "theme", label: "Colour theme", type: "select", value: nextTheme(), options: themes })}
        <label class="check"><input type="checkbox" name="activate"> Make it the active company now</label>
        <p class="hint" style="margin:0">Address, GSTIN, phones, bank and logo start empty; fill them in after adding.</p></form>`,
      foot: `<button class="btn" data-close>${icon("x")} Cancel</button><button class="btn btn-primary" data-ok>${icon("plus")} Add company</button>`,
    });
    const f = m.el.querySelector("[data-new]");
    const submit = (e) => {
      e?.preventDefault();
      busy(m.el.querySelector("[data-ok]"), async () => {
        try {
          const d = formData(f);
          const r = await api.post("/api/admin/companies", d);
          m.close();
          toast(`${d.company_name} added — now fill in its details`, "ok");
          if (d.activate) { await switchCompany(r.company_id); return; }
          await reload(r.company_id);
        } catch (err) { showError(f, err); }
      });
    };
    f.addEventListener("submit", submit);
    m.el.querySelector("[data-ok]").addEventListener("click", submit);
  }

  function nextTheme() {
    const used = new Set(data.companies.map((c) => c.theme));
    return (data.themes.find((t) => !used.has(t.key)) || data.themes[0]).key;
  }

  await load();
  draw();
}
