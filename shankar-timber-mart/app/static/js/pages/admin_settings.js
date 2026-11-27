import { api } from "../api.js";
import { icon } from "../icons.js";
import { busy, digitAttrs, field, formData, showError, store, toast } from "../ui.js";

export async function render(ctx) {
  const { root } = ctx;
  const { settings: s } = await api.get("/api/admin/settings");
  const states = store.meta.states.map((x) => [x.name, `${x.name} (${x.code})`]);
  root.innerHTML = `<form class="stack" novalidate>
    <div class="card"><h3 style="margin-bottom:14px">${icon("building")} Company</h3><div class="form-grid">
      ${field({ name: "company_name", label: "Company name", value: s.company_name, required: true })}
      ${field({ name: "company_tagline", label: "Tagline", value: s.company_tagline })}
      ${field({ name: "address_line1", label: "Address line 1", value: s.address_line1 })}
      ${field({ name: "address_line2", label: "Address line 2", value: s.address_line2 })}
      ${field({ name: "city", label: "City", value: s.city })}
      ${field({ name: "pincode", label: "Pincode", value: s.pincode, attrs: digitAttrs("6") })}
      ${field({ name: "state", label: "State (decides CGST+SGST vs IGST)", type: "select", value: s.state, options: states })}
      ${field({ name: "phones", label: "Phone numbers", value: s.phones, placeholder: "98422 12578, 98422 12576", hint: "Numbers only. Separate two numbers with a comma.", attrs: digitAttrs("phones") })}
      ${field({ name: "email", label: "Email", value: s.email, type: "email" })}
      ${field({ name: "website", label: "Website", value: s.website })}
      ${field({ name: "gstin", label: "Company GSTIN", value: s.gstin, hint: "Printed on every bill. Must match the state." })}
      ${field({ name: "pan", label: "PAN", value: s.pan })}
    </div></div>
    <div class="card"><h3 style="margin-bottom:14px">${icon("upload")} Logo</h3>
      <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><img src="/api/logo?ts=${Date.now()}" alt="Logo" style="width:96px;height:96px;object-fit:contain;border-radius:14px;background:#fff;border:1px solid var(--border)" data-logo>
      <label class="btn">${icon("upload")} Upload PNG / JPG<input type="file" accept="image/png,image/jpeg" data-file hidden></label>
      <button type="button" class="btn btn-ghost" data-resetlogo>${icon("undo")} Use default logo</button></div></div>
    <div class="card"><h3 style="margin-bottom:14px">${icon("percent")} Tax, numbering & terms</h3><div class="form-grid">
      ${field({ name: "default_gst_rate", label: "Default GST % for new products", type: "select", value: s.default_gst_rate, options: ["0", "5", "12", "18", "28", "40"] })}
      <label class="check"><input type="checkbox" name="round_off" ${s.round_off === "1" ? "checked" : ""}> Round grand total to nearest rupee</label>
      ${field({ name: "estimate_prefix", label: "Estimate number prefix", value: s.estimate_prefix, hint: "e.g. EST → EST/26-27/0001" })}
      ${field({ name: "invoice_prefix", label: "Invoice number prefix", value: s.invoice_prefix, hint: "Numbers restart every April (financial year)" })}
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
    <div class="btn-row end"><button class="btn btn-primary btn-lg" type="submit">${icon("check")} Save settings</button></div></form>
    <div class="card" style="margin-top:16px" data-voice-learning>
      <h3 style="margin-bottom:8px">${icon("mic")} Voice learning <small class="ta muted" lang="ta">குரல் கற்றல்</small></h3>
      <p class="muted" style="margin:0 0 10px">Every time someone corrects a misheard answer (English or Tamil), the voice assistant remembers it for the whole shop
        and uses it next time. It also learns your customer names and cities each day.</p>
      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><b data-learned>…</b>
        <button type="button" class="btn btn-danger" data-forget>${icon("trash")} Forget everything learned</button></div>
    </div>`;
  const form = root.querySelector("form");
  const vbox = root.querySelector("[data-voice-learning]");
  const showLearned = () => api.get("/api/voice/memory").then((d) => {
    vbox.querySelector("[data-learned]").textContent = `${d.learned} correction${d.learned === 1 ? "" : "s"} learned · ${d.vocabulary.city.length} cities · ${d.vocabulary.name.length} recent customer names`;
  }).catch(() => { vbox.querySelector("[data-learned]").textContent = "Could not load"; });
  showLearned();
  vbox.querySelector("[data-forget]").addEventListener("click", async (e) => {
    const { confirmDialog } = await import("../ui.js");
    if (!(await confirmDialog({ title: "Forget everything learned?", message: "The voice assistant will forget all corrections. Your customers and products are not affected.", ok: "Forget", danger: true }))) return;
    busy(e.currentTarget, async () => { const r = await api.del("/api/voice/memory"); toast(`Forgot ${r.forgotten} corrections`, "ok"); showLearned(); });
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    busy(form.querySelector("[type=submit]"), async () => {
      try {
        const d = formData(form);
        d.round_off = d.round_off ? "1" : "0";
        const r = await api.put("/api/admin/settings", d);
        Object.assign(store.meta.settings, r.settings);
        toast("Settings saved", "ok");
      } catch (err) { showError(form, err); }
    });
  });
  root.querySelector("[data-file]").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("logo", f);
    try { await api.upload("/api/admin/logo", fd); toast("Logo updated", "ok"); refreshLogos(); } catch (err) { showError(root, err); }
  });
  root.querySelector("[data-resetlogo]").addEventListener("click", async () => {
    try { await api.del("/api/admin/logo"); toast("Default logo restored", "ok"); refreshLogos(); } catch (err) { showError(root, err); }
  });
}

function refreshLogos() {
  document.querySelectorAll('img[src^="/api/logo"]').forEach((img) => (img.src = `/api/logo?ts=${Date.now()}`));
}
