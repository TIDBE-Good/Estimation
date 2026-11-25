// Audit log, recycle bin, backup & export (admin only).
import { api, qs } from "../api.js";
import { icon } from "../icons.js";
import { emptyHTML, errorHTML, esc, fdate, fdatetime, field, inr, loadingHTML, pager, showError, toast } from "../ui.js";

export async function render(ctx) {
  if (ctx.mode === "trash") return trash(ctx);
  if (ctx.mode === "backup") return backup(ctx);
  return audit(ctx);
}

const ACTION_LABEL = (a) => a.replaceAll("_", " ");

async function audit(ctx) {
  const { root } = ctx;
  const users = (await api.get("/api/admin/users")).users;
  root.innerHTML = `
    <div class="filters">
      ${field({ name: "q", label: "Search", type: "search", placeholder: "Product, number, user…" })}
      ${field({ name: "action", label: "Action", type: "select", options: [["", "All actions"], ["price", "Price changes"], ["product", "Products"], ["estimate", "Estimates"], ["invoice", "Invoices"], ["payment", "Payments"], ["customer", "Customers"], ["user", "Users"], ["settings", "Settings"], ["login", "Logins"]] })}
      ${field({ name: "user_id", label: "User", type: "select", options: [["", "Everyone"], ...users.map((u) => [u.id, u.full_name])] })}
      ${field({ name: "from", label: "From", type: "date", attrs: "data-nohelper" })}
      ${field({ name: "to", label: "To", type: "date", attrs: "data-nohelper" })}
    </div><div data-list>${loadingHTML()}</div>`;
  let page = 1;
  const params = () => Object.fromEntries([...root.querySelectorAll(".filters [name]")].map((e) => [e.name, e.value]));
  const load = async () => {
    const box = root.querySelector("[data-list]");
    try {
      const d = await api.get("/api/admin/audit" + qs({ ...params(), page }));
      if (!d.items.length) { box.innerHTML = emptyHTML("history", "Nothing recorded for these filters"); return; }
      box.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>What happened</th></tr></thead><tbody>
        ${d.items.map((a) => `<tr><td class="nowrap">${fdatetime(a.created_at)}</td><td>${esc(a.username || "system")}<div class="tiny muted">${esc(a.ip || "")}</div></td><td><span class="badge muted">${esc(ACTION_LABEL(a.action))}</span></td>
          <td>${esc(a.summary || "")}${a.details ? `<details><summary class="small" style="cursor:pointer;color:var(--primary)">Details</summary>${detailsHTML(a.details)}</details>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
      box.appendChild(pager(d.total, d.page, d.size, (p) => { page = p; load(); }));
    } catch (e) { box.innerHTML = errorHTML(e); }
  };
  root.querySelectorAll(".filters [name]").forEach((el) => el.addEventListener(el.type === "search" ? "input" : "change", () => { page = 1; load(); }));
  load();
}

function detailsHTML(det) {
  if (typeof det !== "object") return `<pre class="small">${esc(det)}</pre>`;
  const rows = Object.entries(det).map(([k, v]) => {
    if (v && typeof v === "object" && ("from" in v || "to" in v)) return `<tr><td>${esc(k)}</td><td>${esc(fmt(v.from))}</td><td>→ <b>${esc(fmt(v.to))}</b></td></tr>`;
    if (v && typeof v === "object") return `<tr><td>${esc(k)}</td><td colspan="2">${Object.entries(v).map(([k2, v2]) => `${esc(k2)}: ${esc(fmt(v2?.from))} → <b>${esc(fmt(v2?.to ?? v2))}</b>`).join("<br>")}</td></tr>`;
    return `<tr><td>${esc(k)}</td><td colspan="2">${esc(fmt(v))}</td></tr>`;
  }).join("");
  return `<table class="table small" style="margin-top:6px"><tbody>${rows}</tbody></table>`;
}
function fmt(v) { return v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v); }

async function trash(ctx) {
  const { root } = ctx;
  const d = await api.get("/api/admin/trash");
  root.innerHTML = `<div class="info-box" style="margin-bottom:14px">${icon("info")} Deleted items are kept here safely. Bills are never deleted — they can only be cancelled.</div>
    <div class="grid g2" style="align-items:start">
      <div class="card"><h3 style="margin-bottom:12px">Customers (${d.customers.length})</h3>${d.customers.length ? `<div class="list">${d.customers.map((c) => `<div class="row-card" style="cursor:default"><div class="grow"><div class="t1">${esc(c.name)}</div><div class="t2">${esc(c.code)} · ${esc(c.phone)} · deleted ${fdate(c.deleted_at)} by ${esc(c.deleted_by_name || "")}</div></div><button class="btn btn-sm" data-rc="${c.id}">${icon("undo")} Restore</button></div>`).join("")}</div>` : `<div class="muted">Empty</div>`}</div>
      <div class="card"><h3 style="margin-bottom:12px">Estimates (${d.estimates.length})</h3>${d.estimates.length ? `<div class="list">${d.estimates.map((e) => `<div class="row-card" style="cursor:default"><div class="grow"><div class="t1">${esc(e.number)} · ${esc(e.bill_name)}</div><div class="t2">${inr(e.grand_total)} · deleted ${fdate(e.deleted_at)} by ${esc(e.deleted_by_name || "")}</div></div><button class="btn btn-sm" data-re="${e.id}">${icon("undo")} Restore</button></div>`).join("")}</div>` : `<div class="muted">Empty</div>`}</div>
    </div>`;
  root.querySelectorAll("[data-rc]").forEach((b) => b.addEventListener("click", async () => { try { await api.post(`/api/customers/${b.dataset.rc}/restore`); toast("Customer restored", "ok"); trash(ctx); } catch (e) { showError(root, e); } }));
  root.querySelectorAll("[data-re]").forEach((b) => b.addEventListener("click", async () => { try { await api.post(`/api/estimates/${b.dataset.re}/restore`); toast("Estimate restored", "ok"); trash(ctx); } catch (e) { showError(root, e); } }));
}

async function backup(ctx) {
  const { root } = ctx;
  const exp = [["customers", "Customers"], ["products", "Products & prices"], ["estimates", "Estimates"], ["invoices", "Invoices"], ["invoice_items", "Invoice items (for GST)"], ["payments", "Payments"], ["audit", "Audit log"]];
  root.innerHTML = `
    <div class="grid g2" style="align-items:start">
      <div class="card stack"><h3>${icon("database")} Full backup</h3>
        <p class="muted" style="margin:0">Downloads the complete database (all customers, bills, prices, users) as one file. Keep a copy on a pen drive or Google Drive every week.</p>
        <a class="btn btn-primary btn-lg" href="/api/admin/backup">${icon("download")} Download backup now</a>
        <div class="hint">The app also makes an automatic backup every day it starts (last 14 days are kept in the <span class="kbd">instance/backups</span> folder). To restore, see README → “Restore a backup”.</div></div>
      <div class="card"><h3 style="margin-bottom:12px">${icon("download")} Export to Excel (CSV)</h3>
        <div class="list">${exp.map(([k, l]) => `<a class="row-card" href="/api/admin/export/${k}">${icon("file")}<div class="grow"><div class="t1">${l}</div></div>${icon("download")}</a>`).join("")}</div></div>
    </div>`;
}
