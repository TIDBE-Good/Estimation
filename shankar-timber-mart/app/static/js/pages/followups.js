// WhatsApp follow-ups: a list of every estimate that is not billed. Open a customer (›) to start their follow-up
// or chat with them on WhatsApp. Once started, they get one
// WhatsApp message a day for the days chosen in Settings → WhatsApp (day 1 = today), sent by itself from the company WhatsApp
// (Settings → WhatsApp sender). Billing, cancelling or deleting the estimate ends its follow-up by itself.
import { api } from "../api.js";
import { icon } from "../icons.js";
import { TICK1, TICK2, confirmDialog, emptyHTML, errToast, errorHTML, esc, fdate, inr, loadingHTML, modal, store, toast } from "../ui.js";

const time12 = (t) => {
  const [h, m] = String(t || "10:00").split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const phoneText = (wa) => (wa ? `+91 ${wa.slice(2, 7)} ${wa.slice(7)}` : "");
const LIST_REFRESH_MS = 10000;      // new replies from customers show in the list by themselves


export async function render(ctx) {
  const { root } = ctx;
  let lang = localStorage.getItem("stm_fu_lang") === "ta" ? "ta" : "en";
  const isAdmin = store.user?.role === "admin";
  root.innerHTML = `
    <div data-sender></div>
    <div class="fu-head">
      <p class="small muted" style="margin:0">Customers with an estimate that is not billed. Open a customer (<b>›</b>) to start their follow-up —
        one message a day for <b data-days>7 days</b> — or chat with them on WhatsApp. A bill stops the messages.</p>
      <div class="fu-head-actions">
        <div class="chips fu-lang" role="group" aria-label="Message language">
          <button class="chip sm" data-lang="en">English</button><button class="chip sm" data-lang="ta">தமிழ்</button></div>
        <button type="button" class="btn btn-wa" data-all hidden>${icon("chat")} Start all <span data-all-n></span></button>
      </div>
    </div>
    <div data-list>${loadingHTML()}</div>`;
  const list = root.querySelector("[data-list]");
  const paintLang = () => root.querySelectorAll("[data-lang]").forEach((b) => {
    b.classList.toggle("on", b.dataset.lang === lang); b.setAttribute("aria-pressed", b.dataset.lang === lang);
  });
  paintLang();
  root.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => {
    lang = b.dataset.lang; localStorage.setItem("stm_fu_lang", lang); paintLang(); load();
  }));

  let data = null;
  let timer = null;
  let listSig = "";
  const again = (ms) => { clearTimeout(timer); timer = setTimeout(() => root.isConnected && load(true), ms); };
  async function load(quiet = false) {
    clearTimeout(timer);
    try {
      data = await api.get("/api/followups");
    } catch (e) {
      if (!root.isConnected) return;
      if (quiet && listSig) { again(LIST_REFRESH_MS * 3); return; }   // a passing network blip: keep the list shown
      listSig = "";
      // 404 here means the app server was started before Follow-ups were added: it needs a restart
      list.innerHTML = e.status === 404
        ? `<div class="error-box">${icon("alert")} <b>The app server is running an older version.</b>
            Close the app's server window and start the app again, then reload this page.</div>`
        : errorHTML(e);
      return;
    }
    if (!root.isConnected) return;
    root.querySelector("[data-days]").textContent = `${data.days} ${data.days === 1 ? "day" : "days"}`;
    const ready = data.items.filter((e) => e.startable).length;
    const all = root.querySelector("[data-all]");
    all.hidden = !ready;
    all.querySelector("[data-all-n]").textContent = `(${ready})`;
    root.querySelector("[data-sender]").innerHTML = data.sender.ready ? "" : senderHTML(data.sender);
    const html = data.items.length ? `<div class="list">${data.items.map(rowHTML).join("")}</div>`
      : emptyHTML("chat", "Every estimate is billed. New estimates appear here as soon as they are made.");
    if (html !== listSig) { list.innerHTML = html; listSig = html; }    // unchanged: not redrawn (no flicker)
    // keep the list fresh: customers' replies and messages going out show by themselves
    again(document.hidden ? LIST_REFRESH_MS * 3 : data.items.some((e) => e.state === "queued") ? 8000 : LIST_REFRESH_MS);
  }

  function senderHTML(s) {
    const why = s.online && s.state === "connecting" ? "WhatsApp is connecting…" : "The company WhatsApp is not connected.";
    const fix = isAdmin ? `<a class="btn btn-sm" href="#/admin/settings?section=whatsapp">${icon("settings")} Connect WhatsApp</a>` : `<a class="btn btn-sm" href="#/settings?section=whatsapp">${icon("settings")} Connect WhatsApp</a>`;
    return `<div class="banner warn fu-sender">${icon("alert")}<span>${why} Started follow-ups wait and go out as soon as it is connected.</span>${fix}</div>`;
  }

  function badge(e) {
    switch (e.state) {
      case "not_started": return ["muted", "Not started"];
      case "due": return ["open", "Not sent today"];
      case "failed": return ["danger", "Could not send"];
      case "queued": return ["info", data.sender.ready ? "Sending now…" : "Waiting for WhatsApp"];
      case "auto_waiting": return ["info", `Next message at ${time12(data.sender.send_time)}`];
      case "sent_today": return ["success", "Sent today"];
      case "no_phone": return ["danger", "No mobile number"];
      case "finished": return ["muted", `${data.days} ${data.days === 1 ? "day" : "days"} over`];
      default: return ["muted", e.state];
    }
  }

  function rowHTML(e) {
    const [cls, label] = badge(e);
    const phone = e.wa ? phoneText(e.wa) : "no mobile number";
    const unread = e.unread ? `<span class="badge fu-new">${e.unread} new ${e.unread === 1 ? "reply" : "replies"}</span>` : "";
    return `<div class="row-card fu-row" data-open="${e.id}">
      <div class="grow">
        <div class="t1">${esc(e.bill_name)} <span class="badge ${cls}">${label}</span> ${unread}</div>
        <div class="t2"><a href="#/estimates/${e.id}">${esc(e.number)}</a> · ${fdate(e.estimate_date)} · ${inr(e.grand_total)} · ${esc(phone)}${e.created_by_name ? " · " + esc(e.created_by_name) : ""}</div>
        ${e.state === "failed" && e.error ? `<div class="small fu-err">${icon("alert")} ${esc(e.error)}</div>` : ""}
      </div>
      <button type="button" class="btn btn-ghost btn-icon fu-chev" data-open="${e.id}"
        aria-label="${esc(e.bill_name)}: follow-up and WhatsApp chat" title="Follow-up and WhatsApp chat">${icon("right")}</button>
    </div>`;
  }

  const item = (id) => data.items.find((x) => x.id === Number(id));

  // "Start all": every customer that still has a start button, in one go
  root.querySelector("[data-all]").addEventListener("click", async (ev) => {
    const b = ev.currentTarget;
    const n = data.items.filter((e) => e.startable).length;
    if (!n) return;
    const days = `${data.days} ${data.days === 1 ? "day" : "days"}`;
    if (!(await confirmDialog({
      title: `Start WhatsApp follow-up for ${n} ${n === 1 ? "customer" : "customers"}?`,
      message: `Each of them gets one message a day for ${days}, in ${lang === "ta" ? "Tamil" : "English"}. Today's message goes now; a bill stops the messages.`,
      ok: "Start all",
    }))) return;
    b.disabled = true;
    try {
      const r = await api.post("/api/followups/auto-all", { lang });
      const who = `${r.started} ${r.started === 1 ? "customer" : "customers"}`;
      toast(r.sender?.ready ? `Follow-up started for ${who}. Today's messages are going now.`
        : `Follow-up started for ${who}. WhatsApp is not connected yet — the messages go as soon as it is.`, "ok");
    } catch (err) { errToast(err); }
    b.disabled = false;
    load();
  });

  // a row (or its › button) opens the customer's popup; the estimate number still opens the estimate
  list.addEventListener("click", (ev) => {
    if (ev.target.closest("a")) return;
    const r = ev.target.closest("[data-open]");
    if (r) openCustomer(Number(r.dataset.open));
  });

  /** Start (or start again / try again) the automatic follow-up of one customer. */
  async function startOne(e, b) {
    b.disabled = true;
    try {
      const r = await api.post(`/api/followups/${e.id}/auto`, { lang });
      const sender = r.sender || data.sender;
      if (!sender.ready) toast(`Follow-up started for ${e.bill_name}. WhatsApp is not connected yet — the message goes as soon as it is.`, "ok");
      else if (r.queued) toast(`Follow-up started for ${e.bill_name}. Today's message is going now.`, "ok");
      else toast(`Follow-up started for ${e.bill_name}. The next message goes at ${time12(sender.send_time)}.`, "ok");
    } catch (err) { errToast(err); }
    b.disabled = false;
    await load();
  }

  // ---------------------------------------------------------------- one customer: follow-up trigger and chat
  function openCustomer(id) {
    let e = item(id);
    if (!e) return;
    let chat = null;
    let sig = "";
    let poll = null;
    let wasReady = data.sender.ready;
    const m = modal({
      title: esc(e.bill_name), size: "fu-pop",
      body: `<div data-top></div><div class="fu-thread" data-thread role="log" aria-label="WhatsApp chat" tabindex="0">${loadingHTML()}</div>`,
      foot: `<div class="fu-note" data-note hidden></div>
        <form class="fu-compose" data-compose novalidate>
          <textarea class="input" name="body" rows="1" maxlength="2000" aria-label="Message" placeholder="Type a WhatsApp message…"></textarea>
          <button type="submit" class="btn btn-wa btn-icon" aria-label="Send" title="Send">${icon("send")}</button>
        </form>`,
      onClose: () => { clearTimeout(poll); load(); },
    });
    const el = m.el;
    const thread = el.querySelector("[data-thread]");
    const form = el.querySelector("[data-compose]");
    const box = form.elements.body;

    function trigger() {
      const n = `${data.days} ${data.days === 1 ? "day" : "days"}`;
      const langName = lang === "ta" ? "Tamil" : "English";
      const start = (label, ic) => `<button type="button" class="btn btn-wa" data-start>${icon(ic)} ${label}</button>`;
      switch (e.state) {
        case "no_phone": return ["This customer has no mobile number. Add it to send WhatsApp messages.",
          `<a class="btn" href="#/estimates/${e.id}">${icon("edit")} Add number</a>`];
        case "not_started": return [`One message a day for ${n}, in ${langName}. Today's message goes now.`, start("Start follow-up", "chat")];
        case "finished": return [`The ${n} are over. Start again to send ${n} more.`, start("Start again", "refresh")];
        case "failed": return [e.error || "Today's message could not be sent.", start("Try again", "refresh")];
        default:
          if (!e.auto) return [`One message a day for ${n}, in ${langName}. Today's message goes now.`, start("Start follow-up", "chat")];
          return [`Running: day ${e.day || "–"} of ${data.days}. ${e.state === "sent_today" ? "Today's message is sent; the next one goes"
            : e.state === "queued" ? "Today's message is going now; the next one goes" : "The next message goes"} at ${time12(data.sender.send_time)}.`, ""];
      }
    }

    function drawTop() {
      const [cls, label] = badge(e);
      const [desc, btn] = trigger();
      el.querySelector("[data-top]").innerHTML = `
        <div class="fu-pop-info">
          <span class="badge ${cls}">${label}</span>
          <span class="small muted"><a href="#/estimates/${e.id}">${esc(e.number)}</a> · ${fdate(e.estimate_date)} · ${inr(e.grand_total)} · ${esc(e.wa ? phoneText(e.wa) : "no mobile number")}</span>
        </div>
        <div class="fu-trigger">
          <div class="grow"><b>WhatsApp follow-up</b><div class="small muted">${esc(desc)}</div></div>
          ${btn}
        </div>`;
      el.querySelector("[data-start]")?.addEventListener("click", async (ev) => {
        await startOne(e, ev.currentTarget);
        e = item(id) || e;
        if (el.isConnected) { drawTop(); refresh(); }
      });
      const ready = data.sender.ready;
      const note = el.querySelector("[data-note]");
      note.hidden = ready || !e.wa;
      note.innerHTML = `${icon("alert")} <span>WhatsApp is not connected — messages go as soon as it is.</span>
        <a href="#${isAdmin ? "/admin/settings" : "/settings"}?section=whatsapp">Connect</a>`;
      box.disabled = form.querySelector("[type=submit]").disabled = !e.wa;
      if (!e.wa) box.placeholder = "No mobile number for this customer";
    }

    const dayLabel = (d) => {
      const today = data.today;
      const t = new Date(today + "T00:00:00Z");
      t.setUTCDate(t.getUTCDate() - 1);
      const y = t.toISOString().slice(0, 10);
      return d === today ? "Today" : d === y ? "Yesterday" : fdate(d);
    };
    const at12 = (t) => (t ? `${dayLabel(t.slice(0, 10))} ${time12(t.slice(11, 16))}` : "");
    function tick(x) {
      if (x.dir === "in") return "";
      if (x.status === "failed") return `<span class="fu-tick bad" title="${esc(x.error || "Could not send")}">${icon("alert")} Not sent</span>`;
      const ack = x.ack || 0;
      if (ack >= 3) {
        const t = `Read${x.seen_at ? " " + at12(x.seen_at) : ""}`;
        return `<span class="fu-tick wa read" role="img" aria-label="${esc(t)}" title="${esc(t)}">${TICK2}</span>`;
      }
      if (ack === 2) {
        const t = `Delivered${x.delivered_at ? " " + at12(x.delivered_at) : ""}`;
        return `<span class="fu-tick wa" role="img" aria-label="${esc(t)}" title="${esc(t)}">${TICK2}</span>`;
      }
      if (ack === 1) return `<span class="fu-tick wa" role="img" aria-label="Sent" title="Sent">${TICK1}</span>`;
      const wait = data.sender.ready ? "Sending" : "Waiting for WhatsApp to connect";
      return `<span class="fu-tick" role="img" aria-label="${wait}" title="${wait}">${icon("clock")}</span>`;
    }
    function drawThread() {
      const near = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80;
      if (!chat.items.length) {
        thread.innerHTML = `<div class="fu-empty">${icon("chat")}<p>No messages yet. Type below to message ${esc(e.bill_name)} on WhatsApp —
          their replies show here.</p></div>`;
        return;
      }
      let day = "";
      thread.innerHTML = chat.items.map((x) => {
        const d = (x.at || "").slice(0, 10);
        const sep = d !== day ? `<div class="fu-day"><span>${esc(dayLabel((day = d)))}</span></div>` : "";
        const meta = [x.note, time12((x.at || "").slice(11, 16))].filter(Boolean).map(esc).join(" · ");
        return `${sep}<div class="fu-msg ${x.dir}${x.status === "failed" ? " failed" : ""}">
          <div class="fu-bubble">${x.file_name ? `<div class="fu-file">${icon("file")} <b>${esc(x.file_name)}</b></div>` : ""}${esc(x.body)}</div>
          <div class="fu-meta">${meta} ${tick(x)}</div>
          ${x.status === "failed" && x.error ? `<div class="fu-meta bad">${esc(x.error)}</div>` : ""}</div>`;
      }).join("");
      if (near || !sig) thread.scrollTop = thread.scrollHeight;
    }

    async function refresh() {
      clearTimeout(poll);
      try {
        const r = await api.get(`/api/followups/${id}/chat`);
        if (!el.isConnected) return;
        data.sender = r.sender || data.sender;
        const fresh = item(id);
        if ((fresh && fresh !== e) || wasReady !== data.sender.ready) {   // the list was reloaded meanwhile
          e = fresh || e;
          wasReady = data.sender.ready;
          drawTop();
        }
        const next = JSON.stringify(r.items);
        chat = r;
        if (next !== sig) { drawThread(); sig = next; }
      } catch (err) {
        if (!el.isConnected) return;
        if (!chat) thread.innerHTML = errorHTML(err);
      }
      if (el.isConnected) poll = setTimeout(refresh, document.hidden ? 15000 : 3000);
    }

    const grow = () => { box.style.height = "auto"; box.style.height = Math.min(box.scrollHeight, 140) + "px"; };
    box.addEventListener("input", grow);
    box.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); form.requestSubmit(); }
    });
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const body = box.value.trim();
      if (!body || !e.wa) return;
      const b = form.querySelector("[type=submit]");
      b.disabled = true;
      try {
        await api.post(`/api/followups/${id}/chat`, { body });
        box.value = "";
        grow();
        await refresh();
        thread.scrollTop = thread.scrollHeight;
      } catch (err) { errToast(err); }
      b.disabled = !e.wa;
      box.focus();
    });

    drawTop();
    refresh();
  }
  load();
}
