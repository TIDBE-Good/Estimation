import { api } from "../api.js";
import { icon } from "../icons.js";
import { setLang, setTheme } from "../app.js";
import { forgetLearning } from "../handwriting.js";
import { busy, esc, field, formData, showError, store, toast, fdatetime } from "../ui.js";

export async function render(ctx) {
  const { root } = ctx;
  const u = store.user;
  const perms = [["perm_view_all_customers", "See all customers"], ["perm_edit_customers", "Edit customers"], ["perm_discount", `Give discount (up to ${u.max_discount_pct}%)`],
    ["perm_create_invoice", "Make bills"], ["perm_record_payment", "Receive payments"], ["perm_view_reports", "View reports"]];
  root.innerHTML = `
    <div class="grid g2" style="align-items:start">
      <div class="stack">
        <div class="card"><h2>${esc(u.full_name)}</h2><div class="muted">${esc(u.username)} · ${u.role === "admin" ? "Administrator" : "Staff"}</div>
          <div class="small muted" style="margin-top:6px">Last login: ${fdatetime(u.last_login_at)}</div>
          <div class="divider"></div><div class="label" style="margin-bottom:8px">What I can do</div>
          <div class="chips">${perms.map(([k, l]) => `<span class="badge ${u[k] ? "success" : "muted"}">${u[k] ? "✓" : "✕"} ${esc(l)}</span>`).join("")}</div></div>
        <div class="card"><h3 style="margin-bottom:12px">${icon("sun")} Appearance</h3>
          <div class="label">Theme</div>
          <div class="chips" data-theme style="margin:8px 0 16px">${[["light", "sun", "Light mode"], ["dark", "moon", "Dark mode"], ["system", "settings", "Same as device"]].map(([v, ic, l]) => `<button class="chip ${u.theme === v ? "on" : ""}" data-v="${v}">${icon(ic)} ${l}</button>`).join("")}</div>
          <div class="label">Labels</div>
          <div class="chips" data-lang style="margin-top:8px">${[["both", "English + தமிழ்"], ["en", "English only"]].map(([v, l]) => `<button class="chip ${u.lang === v ? "on" : ""}" data-v="${v}">${l}</button>`).join("")}</div>
          <div class="divider"></div>
          <button class="btn btn-sm" data-hw>${icon("pen")} Reset my handwriting learning</button></div>
      </div>
      <form class="card stack" novalidate><h3>${icon("key")} Change password</h3>
        ${field({ name: "current_password", label: "Current password", type: "password", required: true, attrs: 'autocomplete="current-password"' })}
        ${field({ name: "new_password", label: "New password", type: "password", required: true, hint: "At least 8 characters with letters and numbers.", attrs: 'autocomplete="new-password"' })}
        ${field({ name: "confirm", label: "Repeat new password", type: "password", required: true, attrs: 'autocomplete="new-password"' })}
        <button class="btn btn-primary btn-lg" type="submit">${icon("check")} Change password</button></form>
    </div>`;
  root.querySelectorAll("[data-theme] [data-v]").forEach((b) => b.addEventListener("click", () => {
    setTheme(b.dataset.v);
    root.querySelectorAll("[data-theme] [data-v]").forEach((x) => x.classList.toggle("on", x === b));
  }));
  root.querySelectorAll("[data-lang] [data-v]").forEach((b) => b.addEventListener("click", () => {
    setLang(b.dataset.v);
    root.querySelectorAll("[data-lang] [data-v]").forEach((x) => x.classList.toggle("on", x === b));
  }));
  root.querySelector("[data-hw]").addEventListener("click", () => { forgetLearning(); toast("Handwriting learning reset", "ok"); });
  const form = root.querySelector("form");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    busy(form.querySelector("[type=submit]"), async () => {
      const d = formData(form);
      if (d.new_password !== d.confirm) { showError(form, { field: "confirm", message: "Passwords do not match" }); return; }
      try {
        await api.post("/api/auth/change-password", d);
        store.weakPassword = false;
        document.querySelector(".banner.warn")?.closest(".content")?.remove();
        form.reset();
        toast("Password changed", "ok");
      } catch (err) { showError(form, err); }
    });
  });
}
