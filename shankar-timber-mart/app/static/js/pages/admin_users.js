import { api } from "../api.js";
import { icon } from "../icons.js";
import { badge, busy, digitAttrs, esc, fdatetime, field, formData, initials, modal, showError, store, toast } from "../ui.js";

const PERMS = [["perm_view_all_customers", "See ALL customers (off = only their own)"], ["perm_edit_customers", "Edit customer details"],
  ["perm_create_invoice", "Make bills from estimates"], ["perm_record_payment", "Receive payments / advance"], ["perm_discount", "Give discounts"],
  ["perm_view_reports", "See reports & everyone's numbers"]];

export async function render(ctx) {
  const { root } = ctx;
  const { users } = await api.get("/api/admin/users");
  ctx.setActions(`<button class="btn btn-primary" data-new>${icon("userPlus")} <span class="desktop-only">Add staff</span></button>`).querySelector("[data-new]").addEventListener("click", () => edit(null));
  root.innerHTML = `<div class="info-box" style="margin-bottom:14px">${icon("shield")}<div>Staff can never delete records or change prices. Turn a person <b>off</b> to block their login immediately — their old work stays.</div></div>
    <div class="list">${users.map((u) => `<button class="row-card" data-id="${u.id}" style="text-align:left;width:100%;${u.is_active ? "" : "opacity:.6"}"><div class="avatar">${esc(initials(u.full_name))}</div>
      <div class="grow"><div class="t1">${esc(u.full_name)} ${u.role === "admin" ? badge("info", "Admin") : ""} ${u.is_active ? "" : badge("cancelled", "Deactivated")}</div>
      <div class="t2">${esc(u.username)}${u.phone ? " · " + esc(u.phone) : ""} · ${u.estimates} estimates · last login ${u.last_login_at ? fdatetime(u.last_login_at) : "never"}</div></div>${icon("edit")}</button>`).join("")}</div>`;
  root.querySelectorAll("[data-id]").forEach((b) => b.addEventListener("click", () => edit(users.find((u) => u.id === Number(b.dataset.id)))));

  function edit(u) {
    const isNew = !u;
    u = u || { role: "employee", is_active: true, perm_view_all_customers: true, perm_edit_customers: true, perm_create_invoice: true, perm_record_payment: true, max_discount_pct: 0 };
    const self = u.id === store.user.id;
    const m = modal({
      title: isNew ? "Add staff member" : `Edit ${esc(u.full_name)}`,
      body: `<form class="stack" novalidate><div class="form-grid">
        ${field({ name: "full_name", label: "Full name", value: u.full_name, required: true })}
        ${field({ name: "username", label: "Login username", value: u.username, required: true, attrs: isNew ? 'autocapitalize="none" data-nohelper' : "readonly data-nohelper", hint: isNew ? "Small letters, no spaces" : "Cannot be changed" })}
        ${field({ name: "phone", label: "Phone", value: u.phone, type: "tel", placeholder: "10 digits", attrs: digitAttrs("phone") })}
        ${field({ name: "role", label: "Role", type: "select", value: u.role, options: [["employee", "Staff (employee)"], ["admin", "Admin (full access)"]], attrs: self ? "disabled" : "" })}
        ${isNew ? field({ name: "password", label: "Password", type: "password", required: true, hint: "8+ characters with letters and numbers", attrs: 'autocomplete="new-password"' }) : ""}
      </div>
      <div data-perms ${u.role === "admin" ? "hidden" : ""}><div class="label" style="margin:6px 0">Permissions</div>
        ${PERMS.map(([k, l]) => `<label class="check"><input type="checkbox" name="${k}" ${u[k] ? "checked" : ""}> ${l}</label>`).join("")}
        ${field({ name: "max_discount_pct", label: "Maximum discount allowed (%)", type: "number", value: u.max_discount_pct ?? 0, inputmode: "decimal" })}</div>
      <label class="check" style="font-size:1.05rem"><input type="checkbox" name="is_active" ${u.is_active ? "checked" : ""} ${self ? "disabled" : ""}> Account active (can log in)</label></form>`,
      foot: `${!isNew ? `<button class="btn" data-reset>${icon("key")} Reset password</button>` : ""}<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-ok>${icon("check")} Save</button>`,
    });
    const form = m.el.querySelector("form");
    form.querySelector("[name=role]").addEventListener("change", (e) => (form.querySelector("[data-perms]").hidden = e.target.value === "admin"));
    m.el.querySelector("[data-ok]").addEventListener("click", (e) => busy(e.currentTarget, async () => {
      const d = formData(form);
      if (self) { d.role = "admin"; d.is_active = true; }
      try {
        isNew ? await api.post("/api/admin/users", d) : await api.put(`/api/admin/users/${u.id}`, d);
        m.close(); toast("Saved", "ok"); render(ctx);
      } catch (err) { showError(form, err); }
    }));
    m.el.querySelector("[data-reset]")?.addEventListener("click", () => {
      const r = modal({
        title: `Reset password · ${esc(u.username)}`, size: "narrow",
        body: `<form novalidate>${field({ name: "password", label: "New password", type: "password", required: true, hint: "8+ characters with letters and numbers. The user will be logged out everywhere.", attrs: 'autocomplete="new-password"' })}</form>`,
        foot: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-ok>${icon("check")} Set password</button>`,
      });
      const f = r.el.querySelector("form");
      r.el.querySelector("[data-ok]").addEventListener("click", (ev) => busy(ev.currentTarget, async () => {
        try { await api.post(`/api/admin/users/${u.id}/reset-password`, formData(f)); r.close(); toast("Password reset", "ok"); } catch (err) { showError(f, err); }
      }));
    });
  }
}
