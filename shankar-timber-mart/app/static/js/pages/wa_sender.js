// Settings → WhatsApp: link the company WhatsApp number to the app by scanning a QR code with the company phone,
// and choose when the follow-up messages go and for how many days. The app runs the WhatsApp connection itself.
import { api } from "../api.js";
import { icon } from "../icons.js";
import { busy, confirmDialog, esc, isAdmin, showError, toast } from "../ui.js";

const MAX_DAYS = 90;
const fmt = (n) => {
  const d = String(n || "").replace(/\D/g, "");
  const ten = d.length === 12 && d.startsWith("91") ? d.slice(2) : d;
  return ten.length === 10 ? `+91 ${ten.slice(0, 5)} ${ten.slice(5)}` : d ? `+${d}` : "";
};
const dayWord = (n) => `${n} ${n === 1 ? "day" : "days"}`;
const time12 = (t) => {
  const [h, m] = String(t || "10:00").split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/** Fill `el` with the WhatsApp card and keep it up to date while it is on screen. */
export function mountSender(el) {
  let st = null;
  let timer = null;
  let qrShown = false;     // the QR code is shown only after a click on its box

  function waiting() {
    switch (st.phase) {
      case "unsupported": return ["off", "Not available on this online server", "Open the app on the shop computer (where it is installed) to link WhatsApp."];
      case "no_node": return ["off", "One-time setup needed on this computer", `Install <b>Node.js</b> (LTS) from <a href="https://nodejs.org" target="_blank" rel="noopener">nodejs.org</a>, then open this page again.`];
      case "busy": return ["off", "WhatsApp is in use by another copy of the app", "Only one copy of the app on this computer can connect WhatsApp. Use that copy, or close it."];
      case "old_node": return ["off", "Node.js on this computer is too old", `Install the latest <b>Node.js</b> (LTS) from <a href="https://nodejs.org" target="_blank" rel="noopener">nodejs.org</a>, then open this page again.`];
      case "installing": return ["wait", "Getting WhatsApp ready…", "First time only — this needs internet and takes a minute or two."];
      case "install_failed":
      case "failed": return ["off", "Could not start WhatsApp", `Check the internet connection — trying again by itself.${st.error ? ` <span class="muted">(${esc(st.error)})</span>` : ""}`];
      default: return ["wait", "Connecting to WhatsApp…", "This takes a few seconds."];
    }
  }

  // ---------------------------------------------------------------- live part: status and QR code
  function statusHTML() {
    if (st.ready) {
      return `<div class="wa-status" data-tone="on" role="status"><span class="wa-light" aria-hidden="true"></span>
        <div style="flex:1;min-width:200px"><b>Connected: ${esc(fmt(st.me))}${st.name ? ` (${esc(st.name)})` : ""}</b>
        <div class="small muted">Follow-up messages go out from this WhatsApp number.</div></div>
        ${isAdmin() ? `<button type="button" class="btn btn-ghost" data-unlink>${icon("logout")} Unlink</button>` : ""}</div>`;
    }
    if (st.qr) {
      return `<div class="wa-status" data-tone="wait" role="status"><span class="wa-light" aria-hidden="true"></span>
        <div style="flex:1;min-width:0"><b>Not connected</b><div class="small muted">Scan the QR code with WhatsApp on the company phone to connect.</div></div></div>`;
    }
    const [tone, title, sub] = waiting();
    return `<div class="wa-status" data-tone="${tone}" role="status"><span class="wa-light" aria-hidden="true"></span>
      <div style="flex:1;min-width:0"><b>${title}</b><div class="small muted">${sub}</div></div></div>`;
  }

  function qrHTML() {
    if (st.ready || !st.qr) return "";
    const pic = qrShown
      ? `<img src="${esc(st.qr)}" alt="WhatsApp link QR code" width="240" height="240">`
      : `<button type="button" class="wa-qr-hidden" data-show-qr aria-label="Show the QR code">
          ${icon("grid")}<b>Click to show QR code</b></button>`;
    return `<div class="wa-qr">${pic}
      <ol class="small"><li>Open <b>WhatsApp</b> on the company phone.</li>
      <li>Tap <b>⋮</b> or <b>Settings</b> → <b>Linked devices</b> → <b>Link a device</b>.</li>
      <li>Point the phone at this code. It changes every few seconds — that is normal.</li></ol></div>`;
  }

  function drawLive() {
    el.querySelector("[data-wa-live]").innerHTML = statusHTML();
    const qr = qrHTML();
    const box = el.querySelector("[data-wa-qr]");
    box.innerHTML = qr;
    box.hidden = !qr;
    el.querySelector(".wa-body").classList.toggle("solo", !qr);
    el.querySelector("[data-show-qr]")?.addEventListener("click", () => { qrShown = true; drawLive(); });
    el.querySelector("[data-unlink]")?.addEventListener("click", async (e) => {
      if (!(await confirmDialog({ title: "Unlink this WhatsApp number?", message: `Follow-up messages stop until a number is linked again. ${esc(fmt(st.me))} keeps working normally on the phone.`, ok: "Unlink", danger: true }))) return;
      busy(e.currentTarget, async () => {
        try {
          await api.put("/api/followups/sender", { logout: true });
          toast("Unlinking — a new QR code appears in a few seconds", "ok");
        } catch (err) { showError(el, err); }
      });
    });
  }

  // ---------------------------------------------------------------- follow-up settings (drawn once)
  function settingsHTML() {
    return `<form class="wa-settings" data-wa-settings novalidate>
      <h4>${icon("settings")} Follow-up settings</h4>
      <div class="field">
        <label for="wa-time">Daily send time</label>
        <input id="wa-time" class="input" type="time" name="send_time" value="${esc(st.send_time || "10:00")}" required data-nohelper>
      </div>
      <div class="field">
        <label for="wa-days">Number of days</label>
        <div class="wa-days">
          <button type="button" class="btn" data-step="-1" aria-label="One day less">−</button>
          <input id="wa-days" class="input" name="days" type="text" inputmode="numeric" maxlength="2" value="${st.days || 7}" data-nohelper>
          <button type="button" class="btn" data-step="1" aria-label="One day more">+</button>
          <span class="muted">days</span>
        </div>
      </div>
      <button class="btn btn-primary" type="submit">${icon("check")} Save settings</button>
    </form>`;
  }

  function bindSettings() {
    const f = el.querySelector("[data-wa-settings]");
    const days = f.days;
    const read = () => Math.min(Math.max(parseInt(days.value, 10) || 1, 1), MAX_DAYS);
    const minus = f.querySelector("[data-step='-1']");
    const plus = f.querySelector("[data-step='1']");
    const edges = () => { minus.disabled = read() <= 1; plus.disabled = read() >= MAX_DAYS; };
    // only 1 to 90 can be typed: a key that would make it 0, more than 90 or not a number is ignored
    const ok = (v) => v === "" || (/^[1-9]\d?$/.test(v) && Number(v) <= MAX_DAYS);
    let last = days.value;
    let good = days.value;                              // the last number in the box (an emptied box goes back to it)
    days.addEventListener("beforeinput", (e) => {
      if (!e.inputType.startsWith("insert")) return;
      const v = days.value.slice(0, days.selectionStart) + (e.data ?? "") + days.value.slice(days.selectionEnd);
      if (!ok(v)) e.preventDefault();
    });
    days.addEventListener("input", () => {
      if (!ok(days.value)) days.value = last;          // pasted / dropped text that is not 1–90
      last = days.value;
      if (last) good = last;
      edges();
    });
    days.addEventListener("blur", () => { days.value = last = good = days.value || good; edges(); });
    // − / + : one day per tap; keep pressing to count quickly (stops at 1 and at 90)
    let hold = null;
    const stop = () => { clearTimeout(hold); clearInterval(hold); hold = null; };
    const step = (by) => {
      const next = Math.min(Math.max(read() + by, 1), MAX_DAYS);
      days.value = last = good = String(next);
      edges();
      if (next === 1 || next === MAX_DAYS) stop();
    };
    f.querySelectorAll("[data-step]").forEach((b) => {
      const by = Number(b.dataset.step);
      b.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        step(by);
        stop();
        let n = 0;
        hold = setTimeout(() => { hold = setInterval(() => step(by * (++n > 12 ? 5 : 1)), 70); }, 400);
      });
      ["pointerup", "pointerleave", "pointercancel"].forEach((t) => b.addEventListener(t, stop));
      b.addEventListener("click", (e) => { if (e.detail === 0) step(by); });   // keyboard: Enter / Space
    });
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      days.value = read();
      busy(f.querySelector("[type=submit]"), async () => {
        try {
          const r = await api.put("/api/followups/sender", { send_time: f.send_time.value, days: read() });
          st = { ...st, send_time: r.send_time, days: r.days };
          f.send_time.value = r.send_time;
          days.value = last = good = String(r.days);
          edges();
          toast(`Saved — follow-ups run for ${dayWord(r.days)}, messages at ${time12(r.send_time)}`, "ok");
        } catch (err) { showError(f, err); }
      });
    });
    edges();
  }

  function drawAll() {
    el.innerHTML = `<h3 style="margin-bottom:12px">${icon("chat")} WhatsApp <small class="ta muted" lang="ta">வாட்ஸ்அப்</small></h3>
      <div data-wa-live></div>
      <div class="wa-body"><div class="wa-qr-col" data-wa-qr></div>${settingsHTML()}</div>`;
    bindSettings();
    drawLive();
  }

  const KEYS = ["state", "ready", "qr", "me", "phase"];
  async function refresh() {
    clearTimeout(timer);
    if (!el.isConnected) return;
    try {
      const next = await api.get("/api/followups/sender");
      const first = !st;
      const changed = first || KEYS.some((k) => (next[k] ?? null) !== (st[k] ?? null));
      // a new QR picture while it is hidden changes nothing on screen
      const onlyQr = !first && st.qr && next.qr && !qrShown && KEYS.every((k) => k === "qr" || (next[k] ?? null) === (st[k] ?? null));
      st = { ...next, send_time: first ? next.send_time : st.send_time, days: first ? next.days : st.days };
      if (first) drawAll();
      else if (changed && !onlyQr) drawLive();
    } catch (err) {
      if (!st) { el.innerHTML = `<h3>${icon("chat")} WhatsApp</h3>`; showError(el, err); }
    }
    if (el.isConnected) timer = setTimeout(refresh, st && st.ready ? 10000 : 2500);
  }

  el.innerHTML = `<h3>${icon("chat")} WhatsApp</h3><p class="muted">Loading…</p>`;
  refresh();
}
