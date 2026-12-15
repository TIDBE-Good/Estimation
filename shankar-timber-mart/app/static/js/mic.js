// The microphone for voice input. In desktop Chrome the app opens the microphone itself and hands its sound to speech
// recognition, so it can use the microphone picked in "Mic & voice" (not only the computer's default one), show a live
// level, notice a microphone that gives no sound, and hear English and Tamil at the same time.
// The sound goes to recognition as the microphone gives it: in tests with quiet, noisy, echoey and over-loud recordings
// (Indian English and Tamil), the browser's own clean-up (echo, noise, auto-gain) made recognition worse — 98 of 126
// right against 106 untouched. Edge, Safari and phones keep listening their own way, to the default microphone.

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const ls = { get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const KEY = "stm_mic", KEY_BOTH = "stm_voice_both";

/** Can recognition listen to a microphone the app opens? Desktop Chrome (Edge's recognition takes its own sound). */
export function ownMic() {
  if (!SR || typeof SR.available !== "function" || !navigator.mediaDevices?.getUserMedia) return false;
  const d = navigator.userAgentData;
  if (!d || d.mobile) return false;
  const brands = (d.brands || []).map((b) => b.brand);
  return brands.includes("Google Chrome") && !brands.some((b) => /edge|opera|brave|vivaldi|yandex|samsung/i.test(b));
}
export const chosenMic = () => ls.get(KEY);
export function chooseMic(id) { ls.set(KEY, id || ""); closeMic(); }
/** Listen for English and Tamil together (on unless switched off in "Mic & voice"). */
export const bothLanguages = () => ownMic() && ls.get(KEY_BOTH) !== "0";
export const setBothLanguages = (on) => ls.set(KEY_BOTH, on ? "1" : "0");

/** The microphones on this computer: [{ id, label }] (names appear once the microphone has been allowed). */
export async function listMics() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === "audioinput" && d.deviceId && !["default", "communications"].includes(d.deviceId))
      .map((d, k) => ({ id: d.deviceId, label: d.label || `Microphone ${k + 1}` }));
  } catch { return []; }
}

// One stream, shared by every listener, kept a few seconds after listening so the next answer starts at once.
let cur = null;      // { stream, device, users, idle }
let opening = null;
const live = (s) => s.getAudioTracks().some((t) => t.readyState === "live");
export async function openMic() {
  const device = chosenMic();
  if (opening) { try { await opening; } catch {} }
  if (cur && cur.device === device && live(cur.stream)) { clearTimeout(cur.idle); cur.users++; return cur.stream; }
  closeMic();
  const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
  opening = navigator.mediaDevices.getUserMedia({ audio: device ? { ...audio, deviceId: { exact: device } } : audio })
    .catch((e) => {
      if (!device || e.name === "NotAllowedError" || e.name === "SecurityError") throw e;
      return navigator.mediaDevices.getUserMedia({ audio }); // the chosen microphone is unplugged: the default one
    });
  try {
    const stream = await opening;
    cur = { stream, device, users: 1, idle: null };
    return stream;
  } finally { opening = null; }
}
export function releaseMic(stream) {
  if (!cur || cur.stream !== stream) { if (stream && stream !== cur?.stream) stream.getTracks().forEach((t) => t.stop()); return; }
  cur.users = Math.max(0, cur.users - 1);
  if (cur.users) return;
  clearTimeout(cur.idle);
  const c = cur;
  c.idle = setTimeout(() => { if (cur === c && !c.users) closeMic(); }, 10000);
}
export function closeMic() {
  if (!cur) return;
  clearTimeout(cur.idle);
  cur.stream.getTracks().forEach((t) => t.stop());
  cur = null;
}

// ------------------------------------------------------------------ live level
let ac = null;
function audio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ac || ac.state === "closed") ac = new AC();
  if (ac.state === "suspended") ac.resume().catch(() => {});
  return ac;
}
/** Watches a microphone: onLevel(level 0…1, silent) about 20 times a second; silent = no sound at all has come for
 *  3.5 seconds (a muted or broken microphone). Returns stop(). */
export function watchLevel(stream, onLevel) {
  let c = null, src = null, an = null;
  try { c = audio(); src = c.createMediaStreamSource(stream); an = c.createAnalyser(); an.fftSize = 1024; src.connect(an); }
  catch { return () => {}; }
  const buf = new Float32Array(an.fftSize);
  const t0 = performance.now();
  let loudest = 0, timer = 0, on = true;
  const tick = () => {
    if (!on) return;
    an.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let k = 0; k < buf.length; k++) { const x = buf[k]; sum += x * x; const a = x < 0 ? -x : x; if (a > loudest) loudest = a; }
    const rms = Math.sqrt(sum / buf.length);
    const level = Math.max(0, Math.min(1, (20 * Math.log10(rms + 1e-9) + 60) / 45)); // -60 dB → 0, -15 dB → 1
    const silent = c.state === "running" && performance.now() - t0 > 3500 && loudest < 1e-4;
    try { onLevel(level, silent); } catch {}
    timer = setTimeout(tick, 50);
  };
  tick();
  return () => { on = false; clearTimeout(timer); try { src.disconnect(); } catch {} };
}
