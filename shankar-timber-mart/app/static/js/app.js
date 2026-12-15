// App shell: login, layout, theme (light/dark), language labels, hash router.
import { api, onUnauthorized, refreshCsrf, setCsrf } from "./api.js";
import { icon } from "./icons.js";
import { L, t } from "./i18n.js";
import { can, closeAllModals, errorHTML, esc, field, formData, isAdmin, loadingHTML, showError, store, busy, toast } from "./ui.js";
import { initAssistant } from "./assistant.js";
import { initInputHelper } from "./inputhelper.js";

// the AI assistant's top-bar symbol (the assistant itself loads on first tap)
const AI_ICON = `<svg class="ai-ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="3" width="7" height="11" rx="3.5"></rect><path d="M3.5 11a6 6 0 0 0 12 0"></path><path d="M9.5 17v4"></path><path d="M19 1.8l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z" fill="currentColor" stroke-width="1"></path></svg>`;

// ---------------------------------------------------------------- theme
// colour theme of the active company (chosen in Settings) + each person's light / dark mode
const PALETTES = { teak: "#7A4E2D", ocean: "#1F5F99", forest: "#2E6B45", royal: "#5B3E96", crimson: "#9E2A2F", saffron: "#B4570F", graphite: "#37474F" };
export function applyPalette(key) {
  const p = PALETTES[key] ? key : "teak";
  document.documentElement.dataset.palette = p;
  try { localStorage.setItem("stm_palette", p); } catch {}
  applyTheme(themePref());
}
const mq = window.matchMedia("(prefers-color-scheme: dark)");
export function applyTheme(pref) {
  const mode = pref === "dark" || (pref !== "light" && mq.matches) ? "dark" : "light";
  document.documentElement.dataset.theme = mode;
  const bar = mode === "dark" ? getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#171412"
    : PALETTES[document.documentElement.dataset.palette] || PALETTES.teak;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bar);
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
  ["/reports", "reports", () => import("./pages/reports.js")], // staff see their own figures unless allowed all
  ["/followups", "followups", () => import("./pages/followups.js")], // staff see their own estimates unless allowed all
  ["/profile", "profile", () => import("./pages/profile.js")],
  ["/settings", "mySettings", () => import("./pages/my_settings.js")], // staff: own details and WhatsApp
  ["/admin/products", "products", () => import("./pages/admin_products.js"), null, "admin"],
  ["/admin/products/:id", "products", () => import("./pages/admin_products.js"), "form", "admin"],
  ["/admin/designs", "productDesigns", () => import("./pages/product_designs.js"), null, "admin"],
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
let routeGen = 0; // the latest page visit; an older one that finishes late must not draw over it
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
  // each visit draws into its own fresh box: if an earlier page finishes loading late (quick taps, slow network),
  // it draws into a box that is no longer on screen instead of over the page now showing
  const gen = ++routeGen;
  const root = document.createElement("div");
  root.className = "page-view";
  document.getElementById("page").replaceChildren(root);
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
    setTitle: (s) => { if (gen !== routeGen) return; titleEl.textContent = s; document.title = `${s} · ${companyName()}`; },
    setActions: (html) => {
      if (gen !== routeGen) { const off = document.createElement("div"); off.innerHTML = html; return off; } // a late page: keep it off screen
      actionsEl.innerHTML = html; return actionsEl;
    },
    onLeave: (fn) => { if (gen === routeGen) current.leave = fn; },
  };
  ctx.setTitle(t(m.nav));
  try {
    const mod = await m.loader();
    await mod.render(ctx);
  } catch (e) {
    if (gen !== routeGen) return; // the person has already moved on
    console.error(e);
    root.innerHTML = errorHTML(e);
  }
}

// ---------------------------------------------------------------- layout
function logoUrl() { return store.meta?.settings?.logo_url || "/api/logo"; }
function companyName() { return store.meta?.settings?.company_name || document.title || "Business Manager"; }
/** Browser tab icon + title follow the active company (its own logo, or the built-in one). */
function applyBranding(c) {
  if (!c) return;
  const logo = c.has_logo ? (c.logo_url || `/api/logo?c=${c.company_id}`) : null;
  document.querySelector("link[data-favicon]")?.setAttribute("href", logo || "/static/img/logo.svg");
  document.querySelector("link[data-touch-icon]")?.setAttribute("href", logo || "/static/img/icon-192.png");
  if (c.company_name && !store.user) document.title = c.company_name;
}
/** Make another company active: its name, logo, theme and bill numbering are used from now on. */
export async function switchCompany(id) {
  const r = await api.post(`/api/admin/companies/${id}/activate`);
  await loadMeta();
  const c = r.companies.find((x) => x.is_active);
  if (current.leave) current.leave = null;
  shell();
  route();
  toast(`Now working as ${c ? c.name : "the selected company"}`, "ok");
}
export async function reloadMeta() { await loadMeta(); }

function navLink(href, nav, ic, key) {
  return `<a href="#${href}" data-nav="${nav}">${icon(ic)}${L(key)}</a>`;
}
function shell() {
  const u = store.user;
  const admin = isAdmin();
  document.getElementById("root").innerHTML = `
  <div class="app">
    <aside class="sidebar" aria-label="Main menu">
      <a class="brand" href="#/"><img src="${esc(logoUrl())}" alt=""><div><b>${esc(companyName())}</b><span>Business Manager</span></div></a>
      <nav class="nav">
        <div class="nav-group">${t("work")}</div>
        ${navLink("/", "dashboard", "layout", "home")}
        ${navLink("/estimates/new", "newEstimate", "plus", "newEstimate")}
        ${navLink("/estimates", "estimates", "file", "estimates")}
        ${navLink("/invoices", "invoices", "receipt", "invoices")}
        ${navLink("/payments", "payments", "wallet", "payments")}
        ${navLink("/reports", "reports", "chart", "reports")}
        <a href="#/followups" data-nav="followups">${icon("chat")}${L("followups")}</a>
        ${admin ? "" : navLink("/settings", "mySettings", "settings", "mySettings")}
        ${admin ? `<div class="nav-group">${t("admin")}</div>
        ${navLink("/customers", "customers", "users", "customers")}
        ${navLink("/admin/prices", "priceList", "rupee", "priceList")}
        ${navLink("/admin/products", "products", "package", "products")}
        ${navLink("/admin/designs", "productDesigns", "palette", "productDesigns")}
        ${navLink("/admin/categories", "categories", "grid", "categories")}
        ${navLink("/admin/users", "users", "shield", "users")}
        ${navLink("/admin/settings", "settings", "settings", "settings")}
        ${navLink("/admin/audit", "audit", "history", "audit")}
        ${navLink("/admin/trash", "trash", "trash", "trash")}
        ${navLink("/admin/backup", "backup", "database", "backup")}` : ""}
        <div class="nav-group">${esc(u.full_name)}</div>
        ${admin ? navLink("/profile", "profile", "user", "profile") : ""}
        <a href="#" data-logout>${icon("logout")}${L("logout")}</a>
        <div class="nav-quick"><button type="button" class="btn btn-ghost" data-lang-toggle aria-label="Toggle Tamil labels">${icon("languages")}<span>English / தமிழ்</span></button>
          <button type="button" class="btn btn-ghost btn-icon" data-theme-toggle></button></div>
      </nav>
      <div class="sidebar-foot">${esc(u.role === "admin" ? "Administrator" : "Staff")} · ${esc(u.username)}</div>
    </aside>
    <div class="scrim" data-menu-close></div>
    <div class="main">
      <header class="topbar">
        <button class="btn btn-ghost btn-icon mobile-only" data-menu aria-label="Open menu">${icon("menu")}</button>
        <img class="mobile-brand" src="${esc(logoUrl())}" alt="">
        <div class="title"><h1 id="page-title"></h1></div>
        <div id="page-actions" class="btn-row"></div>
        <button class="btn btn-icon ai-btn" data-ai title="AI assistant — ask anything by voice" aria-label="AI voice assistant">${AI_ICON}</button>
        <button class="btn btn-ghost btn-icon" data-lang-toggle title="English / தமிழ் labels" aria-label="Toggle Tamil labels">${icon("languages")}</button>
        <button class="btn btn-ghost btn-icon" data-theme-toggle></button>
      </header>
      ${store.weakPassword ? `<div class="content" style="padding-bottom:0"><div class="banner warn">${icon("alert")}<span>You are using a default password. <a href="#${admin ? "/profile" : "/settings"}">Change it now</a> to keep the shop data safe.</span></div></div>` : ""}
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
  document.querySelectorAll(".app [data-theme-toggle]").forEach((b) => b.addEventListener("click", toggleTheme));
  document.querySelector("[data-ai]").addEventListener("click", () => import("./agent.js").then((m) => m.openAgent()).catch((e) => toast(e.message, "err")));
  document.querySelectorAll("[data-lang-toggle]").forEach((b) => b.addEventListener("click", () => {
    const next = document.body.classList.contains("lang-en") ? "both" : "en";
    setLang(next);
    toast(next === "en" ? "Tamil labels hidden" : "Tamil labels shown");
  }));
  applyTheme(themePref());
}

// ---------------------------------------------------------------- login
async function showLogin(message) {
  document.querySelector(".fab")?.remove();
  let pub = { company: {}, demo: false };
  try { pub = await api.get("/api/public-meta"); } catch {}
  const c = pub.company || {};
  if (c.theme) applyPalette(c.theme);
  applyBranding(c);
  const place = [c.address_line1, c.city].filter(Boolean).join(", ");
  document.getElementById("root").innerHTML = `
  <div class="login-wrap">
    <section class="login-art">
      <img src="${esc(c.logo_url || "/api/logo")}" alt="${esc(c.company_name || "Company")} logo">
      <h1>${esc(c.company_name || "")}</h1>
      ${c.company_tagline ? `<p class="tagline">${esc(c.company_tagline)}</p>` : ""}
      <p>Estimates, bills, payments and customers — in one simple place.</p>
      ${place || c.phones ? `<div class="contact">${place ? `<span>${icon("pin")} ${esc(place)}</span>` : ""}${c.phones ? `<span>${icon("phone")} ${esc(c.phones)}</span>` : ""}</div>` : ""}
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
  // Put the cursor in Username only if the person has not started on the form yet (on a slow phone this can run
  // late, and it used to pull the cursor away mid-password); phones get no automatic keyboard at all.
  setTimeout(() => {
    const u = form.querySelector("[name=username]");
    const idle = !document.activeElement || document.activeElement === document.body;
    if (window.innerWidth > 640 && idle && !u.value) u.focus();
  }, 50);
}

async function loadMeta() {
  const m = await api.get("/api/meta");
  store.meta = m;
  store.user = m.user;
  applyPalette(m.settings.theme);
  applyBranding(m.settings);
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
  warmUp();
}

/** When the phone is idle after the first page, fetch the daily pages' code in the background so tapping them
 *  later opens at once (one at a time, so it never competes with what the person is doing). */
function warmUp() {
  const next = [() => import("./estimateportal.js"), () => import("./pages/editor.js"), () => import("./pages/estimates.js"),
    () => import("./pages/invoices.js"), () => import("./pages/payments.js"), () => import("./pages/reports.js"),
    () => import("./pages/dashboard.js"), () => import("./agent.js")];
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1200));
  const step = () => { const load = next.shift(); if (load) load().catch(() => {}).finally(() => idle(step, { timeout: 4000 })); };
  idle(step, { timeout: 4000 });
}

// ---------------------------------------------------------------- boot
onUnauthorized(() => { if (store.user) { store.user = null; closeAllModals(); showLogin("Your session ended. Please log in again."); } });
window.addEventListener("hashchange", route);
document.documentElement.dataset.palette = localStorage.getItem("stm_palette") || "teak";
applyTheme(localStorage.getItem("stm_theme") || "system");
applyLang(localStorage.getItem("stm_lang") || "both");
initInputHelper();

// phones: hide the bottom menu while typing (the on-screen keyboard is open)
(function keyboardWatch() {
  const touch = window.matchMedia("(pointer: coarse)").matches;
  if (!touch) return;
  const typing = (el) => el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|button|submit|file|range|color)$/i.test(el.type)) || el.isContentEditable);
  let t = null;
  document.addEventListener("focusin", (e) => { if (typing(e.target)) { clearTimeout(t); document.body.classList.add("kb-open"); } });
  document.addEventListener("focusout", () => { clearTimeout(t); t = setTimeout(() => { if (!typing(document.activeElement)) document.body.classList.remove("kb-open"); }, 120); });
})();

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
