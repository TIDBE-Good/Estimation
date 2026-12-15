// WhatsApp follow-up sender for the billing app.
//
// Links the shop's own WhatsApp number (like WhatsApp Web: the QR code in Settings → WhatsApp is scanned once),
// sends the follow-up messages and the chat messages typed in the app, and passes the customers' replies to the app
// (the app keeps only chats with its customers). No WhatsApp Business API is used.
// It also passes on WhatsApp's receipts, so the app shows the ticks as WhatsApp does (✓ sent, ✓✓ delivered,
// blue ✓✓ read), and tells WhatsApp when a customer's message was opened in the app (the customer sees blue ticks).
//
// Two ways to run it:
//  * Next to the app on the shop computer: the app starts and stops it by itself (app/wa_service.py) and gives it
//    the app's address and its key (APP_URL, SENDER_KEY). Nothing to run by hand.
//  * With the app online (Vercel), which cannot keep a program running: run it on a computer that stays on (the shop
//    computer, or a small cloud server). `node sender.mjs --setup` asks once for the app's address and the sender key
//    (Settings → WhatsApp in the app) and keeps them in sender.config.json; start-sender.bat / start-sender.sh /
//    the Dockerfile then keep it running. See README.md.
//
// Exit codes the app understands: 3 = another copy already runs, 4 = Node.js too old, 5 = not installed completely.

const [NODE_MAJOR] = process.versions.node.split(".").map(Number);
if (NODE_MAJOR < 20) {
  console.error(`Node.js 20 or newer is needed (this computer has ${process.versions.node}). ` +
    "Install the LTS version from nodejs.org.");
  process.exit(4);
}

import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
// where the WhatsApp login, the lock and the sent-log are kept (a cloud server points DATA_DIR at its lasting disk)
const DATA_DIR = resolve(HERE, String(process.env.DATA_DIR || "").trim() || ".");
const CONFIG_FILE = join(DATA_DIR, "sender.config.json");

function readConfig() {
  try { return JSON.parse(readFileSync(CONFIG_FILE, "utf8")); } catch { return {}; }
}

// ------------------------------------------------------------------ one-time setup: node sender.mjs --setup
if (process.argv.includes("--setup")) {
  const { createInterface } = await import("node:readline");
  const rl = createInterface({ input: process.stdin, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (q) => {
    process.stdout.write(q);
    const { value, done } = await lines.next();
    if (done) { console.log("\nSetup stopped."); process.exit(1); }
    return String(value);
  };
  const old = readConfig();
  console.log("\nWhatsApp sender — setup");
  console.log("In the app, open Settings → WhatsApp: it shows the app's address and makes the sender key.\n");
  let url = "";
  while (!/^https?:\/\/[^\s/]+/i.test(url)) {
    url = (await ask(`App address${old.app_url ? ` [${old.app_url}]` : ""}: `)).trim() || old.app_url || "";
    url = url.replace(/\/+$/, "");
    if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
  }
  let k = "";
  while (!/^wa_\S{20,}$/.test(k)) {
    k = (await ask(`Sender key (starts with wa_)${old.sender_key ? " [keep the saved key]" : ""}: `)).trim()
      || old.sender_key || "";
    if (!/^wa_\S{20,}$/.test(k)) console.log("That is not a sender key. Copy it from Settings → WhatsApp → Sender key.");
  }
  rl.close();
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(CONFIG_FILE, JSON.stringify({ app_url: url, sender_key: k }, null, 2));
  console.log(`\nSaved in ${CONFIG_FILE}. Start the sender now (start-sender.bat).`);
  process.exit(0);
}

// loaded after the Node.js check above, so an old Node.js gets a clear message instead of a crash
let baileys, pino, QRCode;
try {
  baileys = await import("@whiskeysockets/baileys");
  pino = (await import("pino")).default;
  QRCode = (await import("qrcode")).default;
} catch (e) {
  console.error(`WhatsApp is not installed completely (${e.message}). ` +
    "Delete the whatsapp-sender/node_modules folder; the app installs it again by itself.");
  process.exit(5);
}
const makeWASocket = baileys.default?.default || baileys.default || baileys.makeWASocket;
const { Browsers, DisconnectReason, fetchLatestBaileysVersion, useMultiFileAuthState, normalizeMessageContent,
  generateMessageIDV2 } = baileys;

const AUTH_DIR = join(DATA_DIR, "auth");
const LOCK_FILE = join(DATA_DIR, "sender.lock");
const JOURNAL_FILE = join(DATA_DIR, "sent-log.json");   // messages already sent: never sent twice
const HEARTBEAT_MS = 20_000;     // tell the app we are alive
const POLL_MS = 4_000;           // look for messages to send (chat messages typed in the app go within seconds)
const CHAT_GAP_MS = 1_500;       // between two chat messages
const GAP_MIN_MS = 8_000;        // wait between two messages, so the number looks like a person typing
const GAP_MAX_MS = 20_000;
const JOURNAL_KEEP_DAYS = 10;

function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

// ------------------------------------------------------------------ settings (given by the app, or saved by --setup)
const saved = readConfig();
const appUrl = String(process.env.APP_URL || saved.app_url || "").trim().replace(/\/+$/, "");
const key = String(process.env.SENDER_KEY || saved.sender_key || "").trim();
if (!/^https?:\/\//i.test(appUrl) || !key) {
  fail("The app's address and the sender key are not set. Run:  node sender.mjs --setup\n" +
    "(or set APP_URL and SENDER_KEY). Both are shown in the app: Settings → WhatsApp.");
}
const MANAGED = process.env.SENDER_MANAGED === "1";   // started by the app next to it
const PARENT_PID = Number(process.env.PARENT_PID || 0);
mkdirSync(DATA_DIR, { recursive: true });

// a sender run by hand (not by the app, which keeps its own log) also writes what it does to sender.log
const LOG_FILE = MANAGED ? "" : join(DATA_DIR, "sender.log");
const log = (...a) => {
  const line = [new Date().toLocaleString("en-IN"), "|", ...a].join(" ");
  console.log(line);
  if (!LOG_FILE) return;
  try {
    if (statSync(LOG_FILE, { throwIfNoEntry: false })?.size > 1_000_000) renameSync(LOG_FILE, LOG_FILE + ".old");
    appendFileSync(LOG_FILE, line + "\n");
  } catch { /* the log is only a help */ }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gap = () => GAP_MIN_MS + Math.floor(Math.random() * (GAP_MAX_MS - GAP_MIN_MS));

// ------------------------------------------------------------------ only one sender on this computer
// The lock holds "pid time" and is refreshed every heartbeat; one not refreshed for a minute is left
// over from a sender that was killed (Windows can give its process number to another program).
function readLock() {
  try {
    const [pid, at] = readFileSync(LOCK_FILE, "utf8").trim().split(/\s+/).map(Number);
    return { pid, at };
  } catch { return null; }
}
function lockedByOther() {
  const lock = readLock();
  if (!lock?.pid || lock.pid === process.pid || Date.now() - (lock.at || 0) >= 60_000) return false;
  try { process.kill(lock.pid, 0); return true; } catch { return false; }   // that sender has ended
}
async function takeLock() {
  // right after the app restarts, the sender of the old app is still closing (it stops within ~5 s): wait for it
  for (let waited = 0; lockedByOther() && waited < 20_000; waited += 1_000) await sleep(1_000);
  if (lockedByOther()) fail("WhatsApp is already connected by another copy of the app on this computer.", 3);
  writeFileSync(LOCK_FILE, `${process.pid} ${Date.now()}`);
}
function touchLock() {
  const lock = readLock();
  if (!lock || lock.pid === process.pid) writeFileSync(LOCK_FILE, `${process.pid} ${Date.now()}`);
}
function dropLock() {
  if (readLock()?.pid === process.pid) rmSync(LOCK_FILE, { force: true });
}

// ------------------------------------------------------------------ journal of sent messages
// A message can go out while the app cannot be told (internet drop, app restarting). The journal
// remembers it, so it is reported later and never sent to the customer a second time.
// Keyed by outbox id + the time the app queued it (a local app database can reuse the id of a deleted message).
let journal = {};   // "id|created_at" (chat: "c<id>|created_at") -> { id, kind, wa_id, at, reported }
const jkey = (item) => `${item.kind === "chat" ? "c" : ""}${item.id}|${item.created_at || ""}`;
try {
  journal = JSON.parse(readFileSync(JOURNAL_FILE, "utf8")) || {};
} catch { journal = {}; }
function saveJournal() {
  const cutoff = Date.now() - JOURNAL_KEEP_DAYS * 86_400_000;
  for (const [id, j] of Object.entries(journal)) if (j.reported && j.at < cutoff) delete journal[id];
  try {
    writeFileSync(JOURNAL_FILE + ".tmp", JSON.stringify(journal));
    renameSync(JOURNAL_FILE + ".tmp", JOURNAL_FILE);
  } catch (e) {
    log("Could not save sent-log.json:", e.message);
  }
}

// ------------------------------------------------------------------ talking to the app
let keyWarned = false;
let keyRefusedUntil = 0;     // a sender on another computer with a wrong key asks again only once a minute
async function app(path, body) {
  if (Date.now() < keyRefusedUntil) throw new Error("wrong key");
  const res = await fetch(appUrl + "/api/wa-sender" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "X-Sender-Key": key, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    if (MANAGED) {
      if (!keyWarned) log("The app refused the key of this sender — it stops; the app starts a new one by itself.");
      keyWarned = true;
      shutdown(1, false);
    } else {
      if (!keyWarned) {
        log("The app refused the sender key (a new key was made in Settings → WhatsApp?). " +
          "Delete sender.config.json and run start-sender.bat again with the new key. Trying again every minute…");
      }
      keyWarned = true;
      keyRefusedUntil = Date.now() + 60_000;
    }
    throw new Error("wrong key");
  }
  keyWarned = false;
  if (!res.ok) {
    const err = new Error(data.error || `app answered ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

let reachWarned = false;
function cannotReach(e) {
  if (e.message === "wrong key") return;
  if (!reachWarned) log(`Cannot reach the app at ${appUrl}: ${e.cause?.code || e.message}. Trying again…`);
  reachWarned = true;
}

let report = { state: "connecting" };
async function sendState(next) {
  if (next) report = next;
  try {
    const res = await app("/state", report);
    // nobody is looking at the QR code in the app: stop (the app starts the sender again when it is opened)
    if (res.idle && report.state === "qr") {
      log("The QR code is not being looked at in the app — stopping until it is opened again.");
      shutdown(0, false);
    }
    if (reachWarned) log("The app can be reached again.");
    reachWarned = false;
  } catch (e) {
    cannotReach(e);
  }
}

/** Tell the app about sent messages it does not know about yet. */
async function flushReports() {
  let changed = false;
  for (const j of Object.values(journal)) {
    if (j.reported) continue;
    try {
      await app("/result", { id: j.id, kind: j.kind, wa_id: j.wa_id, ok: true });
      j.reported = true;
      changed = true;
    } catch (e) {
      if (e.status === 404) { j.reported = true; changed = true; continue; }   // removed in the app meanwhile
      cannotReach(e);
      break;
    }
  }
  if (changed) saveJournal();
}

// ------------------------------------------------------------------ WhatsApp connection
let sock = null;
let ready = false;
let busy = false;
let starting = false;
let stopped = false;
let retries = 0;

async function connect() {
  if (starting || stopped) return;
  starting = true;
  ready = false;
  try {
    if (sock) {
      sock.ev.removeAllListeners();
      try { sock.end(undefined); } catch { /* already closed */ }
      sock = null;
    }
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    let version;
    try {
      ({ version } = await fetchLatestBaileysVersion());
    } catch {
      /* use the version built into Baileys */
    }
    sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger: pino({ level: "silent" }),
      browser: Browsers.windows("Desktop"),
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });
    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", (u) => onUpdate(u).catch((e) => log("Connection problem:", e.message)));
    sock.ev.on("messages.upsert", (u) => onMessages(u).catch((e) => log("Could not read a message:", e.message)));
    sock.ev.on("messages.update", (u) => onReceipts(u));
    await sendState({ state: "connecting" });
  } catch (e) {
    log("Could not start WhatsApp:", e.message);
    later(connect, backoff());
  } finally {
    starting = false;
  }
}

function backoff() {
  retries += 1;
  return Math.min(60_000, 2_000 * 2 ** Math.min(retries - 1, 5));   // 2 s, 4 s … up to 1 min
}

let reconnectTimer = null;
function later(fn, ms) {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(fn, ms);
}

function relink(why) {
  log(why);
  rmSync(AUTH_DIR, { recursive: true, force: true });
  retries = 0;
  sendState({ state: "logged_out" });
  later(connect, 2_000);
}

async function onUpdate({ connection, lastDisconnect, qr }) {
  if (qr) {
    ready = false;
    log("New QR code shown in the app (Settings → WhatsApp).");
    const image = await QRCode.toDataURL(qr, { margin: 1, width: 280 });
    await sendState({ state: "qr", qr: image });
  }
  if (connection === "open") {
    ready = true;
    retries = 0;
    const me = String(sock.user?.id || "").split(":")[0].split("@")[0];
    const name = sock.user?.name || sock.user?.verifiedName || "";
    log(`Connected to WhatsApp +${me}${name ? " (" + name + ")" : ""}. Messages are sent from this number.`);
    await sendState({ state: "open", me, name });
    poll();
  }
  if (connection === "close") {
    ready = false;
    const code = lastDisconnect?.error?.output?.statusCode;
    switch (code) {
      case DisconnectReason.loggedOut:
        relink("This computer was unlinked from WhatsApp. A new QR code will follow.");
        break;
      case DisconnectReason.multideviceMismatch:
        relink("WhatsApp asked to link this computer again. A new QR code will follow.");
        break;
      case DisconnectReason.connectionReplaced:
        stopped = true;
        log("This WhatsApp number was connected by another copy of the app (another computer). " +
          "Stopping here so the two do not fight.");
        await sendState({ state: "replaced" });
        shutdown(1, false);
        break;
      case DisconnectReason.forbidden:
        log("WhatsApp refused this number (403). Check the number works on the phone. Trying again in 10 minutes.");
        await sendState({ state: "connecting" });
        later(connect, 10 * 60_000);
        break;
      case DisconnectReason.restartRequired:
        later(connect, 300);   // normal right after scanning the QR code
        break;
      default: {
        const wait = backoff();
        log(`Connection closed${code ? " (" + code + ")" : ""}; connecting again in ${Math.round(wait / 1000)} s…`);
        await sendState({ state: "connecting" });
        later(connect, wait);
      }
    }
  }
}

// ------------------------------------------------------------------ sending
const NOT_CONNECTED = /connection closed|not connected|timed out|socket|ECONN|lost/i;
const UPLOAD_FAILED = /upload|media|ETIMEDOUT|fetch failed/i;   // the PDF could not be uploaded: tried again

/** The PDF of a chat message (an estimate / invoice sent from the app). null: the app no longer has it. */
async function fileOf(item) {
  const res = await fetch(`${appUrl}/api/wa-sender/file/${item.id}`, {
    headers: { "X-Sender-Key": key }, signal: AbortSignal.timeout(60_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`app answered ${res.status} for the PDF`);
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length ? buf : null;
}

async function sendOne(item) {
  const chat = item.kind === "chat";
  const result = (r) => app("/result", { id: item.id, kind: item.kind, ...r }).catch(cannotReach);
  if (journal[jkey(item)]) {      // went out before, the app was not told: do not send again
    log(`Already sent to +${item.phone} earlier — telling the app.`);
    await flushReports();
    return;
  }
  let jid;
  let waId = "";
  let pdf = null;
  if (item.file_name) {
    try {
      pdf = await fileOf(item);
    } catch (e) {
      cannotReach(e);
      await result({ ok: false, retry: true, error: "Could not get the PDF from the app" });
      return;
    }
    if (!pdf) {
      await result({ ok: false, error: "The PDF was not found — send it again" });
      return;
    }
  }
  try {
    const [found] = (await sock.onWhatsApp(item.phone)) || [];
    if (!found?.exists) {
      log(`Not on WhatsApp: +${item.phone}`);
      await result({ ok: false, error: "This number is not on WhatsApp" });
      return;
    }
    jid = found.jid;
    await sock.presenceSubscribe(jid).catch(() => {});
    await sock.sendPresenceUpdate("composing", jid).catch(() => {});
    await sleep(chat ? 800 : 1_500 + Math.min((item.body || "").length * 15, 4_000));
    await sock.sendPresenceUpdate("paused", jid).catch(() => {});
    // the id is made first, so WhatsApp's echo of this message and its receipts are known to be ours at once
    const messageId = generateMessageIDV2 ? generateMessageIDV2(sock.user?.id) : undefined;
    if (messageId) ownIds.add(messageId);
    const content = pdf
      ? { document: pdf, mimetype: "application/pdf", fileName: item.file_name, ...(item.body ? { caption: item.body } : {}) }
      : { text: item.body };
    const sent = await sock.sendMessage(jid, content, messageId ? { messageId } : {});
    waId = sent?.key?.id || messageId || "";
    if (waId) ownIds.add(waId);
  } catch (e) {
    const msg = String(e?.message || e);
    if (!ready || NOT_CONNECTED.test(msg) || (pdf && UPLOAD_FAILED.test(msg))) {
      log(`WhatsApp connection dropped while sending to +${item.phone}; it will be tried again.`);
      await result({ ok: false, retry: true, error: msg.slice(0, 180) });
    } else {
      log(`Could not send to +${item.phone}: ${msg}`);
      await result({ ok: false, error: msg.slice(0, 180) });
    }
    return;
  }
  // sent: remember it first, then tell the app (retried later if the app cannot be reached now)
  journal[jkey(item)] = { id: item.id, kind: item.kind, wa_id: waId, at: Date.now(), reported: false };
  saveJournal();
  log(`${pdf ? `${item.file_name} sent` : chat ? "Chat message sent" : "Sent"} to +${item.phone}`);
  await flushReports();
}

async function poll() {
  if (!ready || busy || stopped) return;
  busy = true;
  try {
    await flushReports();
    const { items = [], command, reads = [] } = await app("/outbox");
    if (reachWarned) log("The app can be reached again.");
    reachWarned = false;
    if (command === "logout") {
      log("The app asked to unlink this WhatsApp number.");
      ready = false;
      try {
        await sock.logout();     // ends with "logged out" → a new QR code
      } catch {
        relink("Unlinked. A new QR code will follow.");
      }
      return;
    }
    await sendReads(reads);
    for (let i = 0; i < items.length; i++) {
      if (!ready || stopped) {
        await app("/result", { id: items[i].id, kind: items[i].kind, ok: false, retry: true,
          error: "WhatsApp got disconnected" }).catch(cannotReach);
        continue;
      }
      await sendOne(items[i]);
      if (i < items.length - 1) await sleep(items[i + 1].kind === "chat" ? CHAT_GAP_MS : gap());
    }
  } catch (e) {
    cannotReach(e);
  } finally {
    busy = false;
  }
}

// ------------------------------------------------------------------ customers' replies
// Every new message in a one-to-one chat goes to the app; the app keeps only the chats of its customers.
const ownIds = new Set();          // messages this sender sent: their echo is not passed on again
const inbox = [];                  // waiting for the app (it may be restarting)
const MAX_AGE_S = 3 * 86_400;      // older messages (history sync) are not passed on

function textOf(m) {
  const c = normalizeMessageContent ? normalizeMessageContent(m.message) : m.message;
  if (!c) return "";
  const cap = (label, x) => (x?.caption ? `${label}: ${x.caption}` : label);
  if (c.conversation) return c.conversation;
  if (c.extendedTextMessage?.text) return c.extendedTextMessage.text;
  if (c.imageMessage) return cap("📷 Photo", c.imageMessage);
  if (c.videoMessage) return cap("🎬 Video", c.videoMessage);
  if (c.documentMessage) return `📄 ${c.documentMessage.fileName || "Document"}`;
  if (c.audioMessage) return "🎤 Voice message";
  if (c.stickerMessage) return "Sticker";
  if (c.locationMessage) return "📍 Location";
  if (c.contactMessage) return `👤 ${c.contactMessage.displayName || "Contact"}`;
  if (c.buttonsResponseMessage?.selectedDisplayText) return c.buttonsResponseMessage.selectedDisplayText;
  if (c.listResponseMessage?.title) return c.listResponseMessage.title;
  return "";     // reactions, edits, deletions, system messages: not shown
}

async function phoneOf(key) {
  for (const jid of [key.remoteJid, key.remoteJidAlt]) {
    if (jid && jid.endsWith("@s.whatsapp.net")) return jid.split("@")[0].split(":")[0];
  }
  if (key.remoteJid?.endsWith("@lid")) {
    try {
      const pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(key.remoteJid);
      if (pn) return String(pn).split("@")[0].split(":")[0];
    } catch { /* not known yet */ }
  }
  return "";    // groups, status, channels
}

async function onMessages({ messages = [] }) {
  const now = Date.now() / 1000;
  for (const m of messages) {
    const id = m.key?.id;
    if (!id || !m.message || ownIds.has(id)) continue;
    const at = Number(m.messageTimestamp?.low ?? m.messageTimestamp ?? now);
    if (now - at > MAX_AGE_S) continue;
    const body = textOf(m).trim();
    const phone = body ? await phoneOf(m.key) : "";
    if (!phone) continue;
    inbox.push({ phone, body, wa_id: id, at: Math.round(at), from_me: !!m.key.fromMe, jid: m.key.remoteJid || "" });
  }
  if (inbox.length > 500) inbox.splice(0, inbox.length - 500);
  await flushInbox();
}

let flushing = false;
async function flushInbox() {
  if (flushing) return;
  flushing = true;
  try {
    while (inbox.length) {
      await app("/incoming", inbox[0]);
      inbox.shift();
    }
  } catch (e) {
    if (e.status && e.status < 500) inbox.shift();    // refused (bad message): drop it, keep the rest
    else cannotReach(e);
  } finally {
    flushing = false;
  }
}

// ------------------------------------------------------------------ ticks (receipts), like WhatsApp
// WhatsApp tells about every message: sent (2), delivered to the phone (3), read (4), voice note played (5), or refused
// (0). The app keeps the highest for each of its messages. A receipt can come before the app knows the message's id
// (the result report is still on its way): receipts of messages this sender sent are tried again for a while.
const RECEIPT_RETRY_MS = 15 * 60_000;
const receipts = new Map();        // "id|status" -> { wa_id, status, at, since }

function onReceipts(updates = []) {
  for (const { key, update } of updates) {
    const status = update?.status;
    const jid = key?.remoteJid || "";
    if (!key?.id || typeof status !== "number" || !/@(s\.whatsapp\.net|lid)$/.test(jid)) continue;  // 1:1 chats only
    if (status === 1) continue;                    // "pending": nothing to show
    const k = `${key.id}|${status}`;
    if (!receipts.has(k)) receipts.set(k, { wa_id: key.id, status, at: Math.round(Date.now() / 1000), since: Date.now() });
  }
  if (receipts.size > 2000) for (const k of [...receipts.keys()].slice(0, receipts.size - 2000)) receipts.delete(k);
  clearTimeout(receiptTimer);
  receiptTimer = setTimeout(flushReceipts, 400);    // a few together (WhatsApp sends them in bursts)
}

let receiptTimer = null;
let receiptsBusy = false;
async function flushReceipts() {
  if (receiptsBusy || !receipts.size) return;
  receiptsBusy = true;
  try {
    const batch = [...receipts.entries()].slice(0, 200);
    const { unknown = [] } = await app("/receipts", { items: batch.map(([, r]) => r) });
    const missing = new Set(unknown);
    for (const [k, r] of batch) {
      // known to the app: done. Not known: only ours are worth asking again (the app keeps no other chats' messages)
      if (!missing.has(r.wa_id) || !ownIds.has(r.wa_id) || Date.now() - r.since > RECEIPT_RETRY_MS) receipts.delete(k);
    }
  } catch (e) {
    if (e.status && e.status < 500) receipts.clear();     // refused: do not ask again and again
    else cannotReach(e);
  } finally {
    receiptsBusy = false;
  }
}

/** Customers' messages opened in the app: tell WhatsApp they were read, so the customer sees blue ticks. */
async function sendReads(reads) {
  const ok = reads.filter((r) => r.wa_id && /@(s\.whatsapp\.net|lid)$/.test(r.jid || ""));
  if (!ok.length || !ready) return;
  try {
    await sock.readMessages(ok.map((r) => ({ remoteJid: r.jid, id: r.wa_id, fromMe: false })));
  } catch (e) {
    if (!ready || NOT_CONNECTED.test(String(e?.message || e))) return;    // offered again on the next round
    log("Could not mark a customer's message as read:", e?.message || e);  // not tried again: no endless loop
  }
  await app("/reads", { ids: reads.map((r) => r.id) }).catch(cannotReach);
}

// ------------------------------------------------------------------ start and stop
let closing = false;
async function shutdown(code = 0, tell = true) {
  if (closing) return;
  closing = true;
  stopped = true;
  if (tell) {
    log("Stopping the sender.");
    await Promise.race([sendState({ state: "closed" }), sleep(3_000)]);
  }
  try { sock?.end(undefined); } catch { /* closed */ }
  dropLock();
  process.exit(code);
}

process.on("unhandledRejection", (e) => log("Problem:", e?.message || e));
process.on("uncaughtException", (e) => log("Problem:", e?.message || e));
for (const sig of ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"]) process.on(sig, () => shutdown(0));
process.on("exit", dropLock);

if (PARENT_PID) {
  // the app that started this sender has stopped (or restarted): stop too, the new app starts its own
  setInterval(() => {
    try { process.kill(PARENT_PID, 0); } catch { log("The app has stopped — stopping the sender."); shutdown(0, false); }
  }, 2_000);
}
await takeLock();
log(`WhatsApp sender started — app: ${appUrl}`);
setInterval(() => { touchLock(); sendState(); }, HEARTBEAT_MS);
setInterval(poll, POLL_MS);
setInterval(flushInbox, 10_000);
setInterval(flushReceipts, 5_000);
connect();
