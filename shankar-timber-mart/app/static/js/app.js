// App shell: login, layout, theme (light/dark), language labels, hash router.
import { api, onUnauthorized, refreshCsrf, setCsrf } from "./api.js";
import { icon } from "./icons.js";
import { L, t } from "./i18n.js";
import { can, closeAllModals, errorHTML, esc, field, formData, isAdmin, loadingHTML, showError, store, busy, toast } from "./ui.js";
import { initAssistant } from "./assistant.js";
import { initInputHelper } from "./inputhelper.js";

// ---------------------------------------------------------------- theme
const mq = window.matchMedia("(prefers-color-scheme: dark)");
export function applyTheme(pref) {
  const mode = pref === "dark" || (pref !== "light" && mq.matches) ? "dark" : "light";
  document.documentElement.dataset.theme = mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", mode === "dark" ? "#171412" : "#7A4E2D");
  document.querySelectorAll("[data-theme-toggle]").forEach((b) => {
    b.innerHTML = icon(mode === "dark" ? "sun" : "moon");
    b.setAttribute("aria-label", mode === "dark" ? "Switch to light mode" : "Switch to dark mode");
    b.title = b.getAttribute("aria-label");
  });
}
function themePref() { return store.user?.theme || localStorage.getItem("stm_theme") || "system"; }
mq.addEventListener("change", () => applyTheme(themePref()));
export async function setTheme(pref) {
  try { localStorage.setItem("stm_theme", pref); } catch {}
  if (store.user) { store.user.theme = pref; api.patch("/api/auth/prefs", { theme: pref }).catch(() => {}); }
  applyTheme(pref);
}
function toggleTheme() { setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"); }
export function applyLang(lang) { document.body.classList.toggle("lang-en", lang === "en"); }
export async function setLang(lang) {
  try { localStorage.setItem("stm_lang", lang); } catch {}
  if (store.user) { store.user.lang = lang; api.patch("/api/auth/prefs", { lang }).catch(() => {}); }
  applyLang(lang);
}

// ---------------------------------------------------------------- routes
const ROUTES = [
  ["/", "dashboard", () => import("./pages/dashboard.js")],
  ["/customers", "customers", () => import("./pages/customers.js")],
  ["/customers/new", "customers", () => import("./pages/customers.js"), "form"],
  ["/customers/:id", "customers", () => import("./pages/customers.js"), "view"],
  ["/customers/:id/edit", "customers", () => import("./pages/customers.js"), "form"],
  ["/estimates", "estimates", () => import("./pages/estimates.js")],
  ["/estimates/new", "newEstimate", () => import("./pages/editor.js")],
  ["/estimates/:id", "estimates", () => import("./pages/estimates.js"), "view"],
  ["/estimates/:id/edit", "estimates", () => import("./pages/editor.js")],
  ["/estimates/:id/copy", "newEstimate", () => import("./pages/editor.js")],
  ["/invoices", "invoices", () => import("./pages/invoices.js")],
  ["/invoices/:id", "invoices", () => import("./pages/invoices.js"), "view"],
  ["/payments", "payments", () => import("./pages/payments.js")],
  ["/reports", "reports", () => import("./pages/reports.js"), null, "perm_view_reports"],
  ["/profile", "profile", () => import("./pages/profile.js")],
  ["/admin/products", "products", () => import("./pages/admin_products.js"), null, "admin"],
  ["/admin/products/:id", "products", () => import("./pages/admin_products.js"), "form", "admin"],
  ["/admin/prices", "priceList", () => import("./pages/admin_prices.js"), null, "admin"],
  ["/admin/categories", "categories", () => import("./pages/admin_products.js"), "categories", "admin"],
  ["/admin/users", "users", () => import("./pages/admin_users.js"), null, "admin"],
  ["/admin/settings", "settings", () => import("./pages/admin_settings.js"), null, "admin"],
  ["/admin/audit", "audit", () => import("./pages/admin_system.js"), "audit", "admin"],
  ["/admin/trash", "trash", () => import("./pages/admin_system.js"), "trash", "admin"],
  ["/admin/backup", "backup", () => import("./pages/admin_system.js"), "backup", "admin"],
];

function match(path) {
  for (const [pattern, nav, loader, mode, perm] of ROUTES) {
    const pp = pattern.split("/"), ap = path.split("/");
    if (pp.length !== ap.length) continue;
    const params = {};
    let ok = true;
    pp.forEach((seg, i) => {
      if (seg.startsWith(":")) { if (/^\d+$/.test(ap[i])) params[seg.slice(1)] = Number(ap[i]); else ok = false; }
      else if (seg !== ap[i]) ok = false;
    });
    if (ok) return { nav, loader, mode, perm, params };
  }
  return null;
}

let current = { leave: null };
export function navigate(hash) { if (location.hash === hash) route(); else location.hash = hash; }

let lastHash = location.hash;
async function route() {
  if (!store.user) return;
  if (current.leave) {
    const okToLeave = await current.leave();
    if (!okToLeave) { history.replaceState(null, "", lastHash || "#/"); return; }
  }
  lastHash = location.hash;
  current.leave = null;
  closeAllModals();
  document.querySelector(".app")?.classList.remove("menu-open");
  document.body.classList.remove("has-sticky");
  const raw = (location.hash || "#/").slice(1);
  const [path, qstr] = raw.split("?");
  const query = Object.fromEntries(new URLSearchParams(qstr || ""));
  const m = match(path || "/");
  const root = document.getElementById("page");
  const titleEl = document.getElementById("page-title");
  const actionsEl = document.getElementById("page-actions");
  actionsEl.innerHTML = "";
  if (!m) { titleEl.textContent = "Page not found"; root.innerHTML = `<div class="card">${icon("alert")} This page does not exist. <a href="#/">Go home</a></div>`; return; }
  if (m.perm === "admin" && !isAdmin()) { titleEl.textContent = "Not allowed"; root.innerHTML = `<div class="error-box">${icon("lock")} Only the admin can open this page.</div>`; return; }
  if (m.perm && m.perm !== "admin" && !can(m.perm)) { titleEl.textContent = "Not allowed"; root.innerHTML = `<div class="error-box">${icon("lock")} You do not have permission for this page. Ask the admin.</div>`; return; }
  const menuNav = m.nav;
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === menuNav));
  root.innerHTML = loadingHTML();
  window.scrollTo(0, 0);
  const ctx = {
    root, params: m.params, query, mode: m.mode,
    setTitle: (s) => { titleEl.textContent = s; document.title = `${s} · Shankar Timber Mart`; },
    setActions: (html) => { actionsEl.innerHTML = html; return actionsEl; },
    onLeave: (fn) => { current.leave = fn; },
  };
  ctx.setTitle(t(m.nav));
  try {
    const mod = await m.loader();
    await mod.render(ctx);
  } catch (e) {
    console.error(e);
    root.innerHTML = errorHTML(e);
  }
}

// ---------------------------------------------------------------- layout
function navLink(href, nav, ic, key) {
  return `<a href="#${href}" data-nav="${nav}">${icon(ic)}${L(key)}</a>`;
}
function shell() {
  const u = store.user;
  const admin = isAdmin();
  document.getElementById("root").innerHTML = `
  <div class="app">
    <aside class="sidebar" aria-label="Main menu">
      <a class="brand" href="#/"><img src="/api/logo" alt=""><div><b>SHANKAR TIMBER MART</b><span>Business Manager</span></div></a>
      <nav class="nav">
        <div class="nav-group">${t("work")}</div>
        ${navLink("/", "dashboard", "layout", "home")}
        ${navLink("/estimates/new", "newEstimate", "plus", "newEstimate")}
        ${navLink("/estimates", "estimates", "file", "estimates")}
        ${navLink("/invoices", "invoices", "receipt", "invoices")}
        ${navLink("/payments", "payments", "wallet", "payments")}
        ${can("perm_view_reports") ? navLink("/reports", "reports", "chart", "reports") : ""}
        ${admin ? `<div class="nav-group">${t("admin")}</div>
        ${navLink("/customers", "customers", "users", "customers")}
        ${navLink("/admin/prices", "priceList", "rupee", "priceList")}
        ${navLink("/admin/products", "products", "package", "products")}
        ${navLink("/admin/categories", "categories", "grid", "categories")}
        ${navLink("/admin/users", "users", "shield", "users")}
        ${navLink("/admin/settings", "settings", "settings", "settings")}
        ${navLink("/admin/audit", "audit", "history", "audit")}
        ${navLink("/admin/trash", "trash", "trash", "trash")}
        ${navLink("/admin/backup", "backup", "database", "backup")}` : ""}
        <div class="nav-group">${esc(u.full_name)}</div>
        ${navLink("/profile", "profile", "user", "profile")}
        <a href="#" data-logout>${icon("logout")}${L("logout")}</a>
      </nav>
      <div class="sidebar-foot">${esc(u.role === "admin" ? "Administrator" : "Staff")} · ${esc(u.username)}</div>
    </aside>
    <div class="scrim" data-menu-close></div>
    <div class="main">
      <header class="topbar">
        <button class="btn btn-ghost btn-icon mobile-only" data-menu aria-label="Open menu">${icon("menu")}</button>
        <img class="mobile-brand" src="/api/logo" alt="">
        <div class="title"><h1 id="page-title"></h1></div>
        <div id="page-actions" class="btn-row"></div>
        <button class="btn btn-ghost btn-icon" data-lang-toggle title="English / தமிழ் labels" aria-label="Toggle Tamil labels">${icon("languages")}</button>
        <button class="btn btn-ghost btn-icon" data-theme-toggle></button>
      </header>
      ${store.weakPassword ? `<div class="content" style="padding-bottom:0"><div class="banner warn">${icon("alert")}<span>You are using a default password. <a href="#/profile">Change it now</a> to keep the shop data safe.</span></div></div>` : ""}
      <main class="content" id="page" tabindex="-1"></main>
    </div>
    <nav class="bottomnav" aria-label="Quick menu">
      <a href="#/" data-nav="dashboard">${icon("home")}<span>${t("home")}</span></a>
      <a href="#/estimates" data-nav="estimates">${icon("file")}<span>${t("estimates")}</span></a>
      <a href="#/estimates/new" data-nav="newEstimate" class="big"><span class="bubble">${icon("plus")}</span><span>New</span></a>
      <a href="#/invoices" data-nav="invoices">${icon("receipt")}<span>${t("bills")}</span></a>
      <a href="#" data-menu>${icon("menu")}<span>${t("more")}</span></a>
    </nav>
  </div>`;
  const app = document.querySelector(".app");
  document.querySelectorAll("[data-menu]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); app.classList.add("menu-open"); }));
  document.querySelector("[data-menu-close]").addEventListener("click", () => app.classList.remove("menu-open"));
  document.querySelector("[data-logout]").addEventListener("click", async (e) => {
    e.preventDefault();
    if (current.leave && !(await current.leave())) return;
    current.leave = null;
    try { const r = await api.post("/api/auth/logout"); setCsrf(r.csrf); } catch {}
    store.user = null; store.catalog = null;
    location.hash = "#/";
    showLogin();
  });
  document.querySelector("[data-theme-toggle]").addEventListener("click", toggleTheme);
  document.querySelector("[data-lang-toggle]").addEventListener("click", () => {
    const next = document.body.classList.contains("lang-en") ? "both" : "en";
    setLang(next);
    toast(next === "en" ? "Tamil labels hidden" : "Tamil labels shown");
  });
  applyTheme(themePref());
}

// ---------------------------------------------------------------- login
async function showLogin(message) {
  document.querySelector(".fab")?.remove();
  let pub = { company: {}, demo: false };
  try { pub = await api.get("/api/public-meta"); } catch {}
  const c = pub.company || {};
  document.getElementById("root").innerHTML = `
  <div class="login-wrap">
    <section class="login-art">
      <img src="/api/logo" alt="Shankar Timber Mart logo">
      <h1>${esc(c.company_name || "SHANKAR TIMBER MART")}</h1>
      <p>Estimates, bills, payments and customers — in one simple place. Timber · Plywood & MDF · Doors · Windows · Modular Interiors.</p>
      <div class="contact">${icon("pin")} ${esc(c.address_line1 || "")}, ${esc(c.city || "")}<br>${icon("phone")} ${esc(c.phones || "")}</div>
    </section>
    <section class="login-form">
      <form class="card login-card stack" novalidate>
        <div style="display:flex;align-items:center;gap:10px"><h2 style="flex:1">${L("login")}</h2>
          <button type="button" class="btn btn-ghost btn-icon" data-theme-toggle></button></div>
        ${message ? `<div class="info-box">${icon("info")} ${esc(message)}</div>` : ""}
        ${field({ name: "username", label: "Username", labelTa: "பயனர் பெயர்", required: true, attrs: 'autocomplete="username" autocapitalize="none" data-nohelper' })}
        <div class="field" data-field="password"><label class="req" for="pw">Password<small class="ta" lang="ta">கடவுச்சொல்</small></label>
          <div style="position:relative"><input class="input" id="pw" name="password" type="password" autocomplete="current-password" style="padding-right:60px">
          <button type="button" class="btn btn-ghost btn-icon" data-showpw style="position:absolute;right:4px;top:3px" aria-label="Show password">${icon("eye")}</button></div>
          <div class="field-error" hidden></div></div>
        <button class="btn btn-primary btn-lg btn-block" type="submit">${icon("key")} ${L("login")}</button>
        ${pub.demo ? `<div class="hint">Demo logins: <span class="kbd">admin / Admin@123</span> · <span class="kbd">ravi / Employee@123</span></div>` : ""}
      </form>
    </section>
  </div>`;
  applyTheme(themePref());
  document.querySelector(".login-card [data-theme-toggle]").addEventListener("click", toggleTheme);
  const form = document.querySelector(".login-card");
  form.querySelector("[data-showpw]").addEventListener("click", (e) => {
    const p = form.querySelector("#pw"); p.type = p.type === "password" ? "text" : "password";
    e.currentTarget.innerHTML = icon(p.type === "password" ? "eye" : "eyeOff");
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const btn = form.querySelector("[type=submit]");
    busy(btn, async () => {
      try {
        const d = formData(form);
        const r = await api.post("/api/auth/login", d);
        setCsrf(r.csrf);
        store.weakPassword = !!r.weak_password;
        await startApp(r.user);
      } catch (err) { showError(form, err); }
    });
  });
  setTimeout(() => form.querySelector("[name=username]").focus(), 50);
}

async function loadMeta() {
  const m = await api.get("/api/meta");
  store.meta = m;
  store.user = m.user;
}

export async function loadCatalog(force = false) {
  if (!store.catalog || force) store.catalog = await api.get("/api/catalog");
  return store.catalog;
}

async function startApp(user) {
  store.user = user;
  store.catalog = null;
  applyLang(user.lang);
  await loadMeta();
  shell();
  initAssistant();
  route();
}

// ---------------------------------------------------------------- boot
onUnauthorized(() => { if (store.user) { store.user = null; closeAllModals(); showLogin("Your session ended. Please log in again."); } });
window.addEventListener("hashchange", route);
applyTheme(localStorage.getItem("stm_theme") || "system");
applyLang(localStorage.getItem("stm_lang") || "both");
initInputHelper();

(async function boot() {
  try {
    const d = await refreshCsrf();
    store.weakPassword = !!d.weak_password;
    if (d.user) await startApp(d.user);
    else showLogin();
  } catch (e) {
    document.getElementById("root").innerHTML = `<div class="content">${errorHTML(e)}</div>`;
  }
})();
