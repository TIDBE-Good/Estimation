// Offline handwriting recognition: $P point-cloud recogniser (Vatavu, Anthony & Wobbrock, 2012)
// with built-in stroke templates for digits, capital letters and a few symbols.
// Users write one character at a time; corrections are learned (stored on this device).
import { icon } from "./icons.js";
import { esc, modal } from "./ui.js";

const N = 32;
const LEARN_KEY = "stm_hw_learned_v1";

// ---------------------------------------------------------------- templates (0..100 grid, y down)
function ellipse(cx = 50, cy = 50, rx = 38, ry = 50, start = -100, sweep = 360, steps = 20) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((start + (sweep * i) / steps) * Math.PI) / 180;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}
const T = {
  "0": [[ellipse()], [ellipse(50, 50, 30, 50)]],
  "1": [[[[50, 0], [50, 100]]], [[[30, 22], [52, 0], [52, 100]]], [[[30, 22], [52, 0], [52, 100]], [[30, 100], [74, 100]]]],
  "2": [[[[15, 25], [30, 5], [58, 0], [80, 18], [76, 42], [15, 100], [90, 100]]], [[[12, 20], [45, 0], [80, 15], [70, 45], [10, 100], [90, 98]]]],
  "3": [[[[15, 10], [50, 0], [80, 15], [75, 40], [45, 50], [80, 62], [85, 85], [55, 100], [15, 90]]],
        [[[15, 5], [80, 5], [45, 45], [80, 60], [85, 85], [55, 100], [15, 92]]]],
  "4": [[[[60, 0], [10, 70], [90, 70]], [[65, 30], [65, 100]]], [[[20, 0], [15, 55], [85, 55]], [[70, 15], [70, 100]]],
        [[[20, 0], [15, 55], [85, 55]], [[70, 0], [70, 100]]]],
  "5": [[[[80, 0], [25, 0], [20, 45], [55, 38], [80, 55], [80, 80], [55, 100], [15, 92]]],
        [[[25, 0], [20, 45], [55, 38], [80, 55], [80, 80], [55, 100], [15, 92]], [[25, 0], [80, 0]]]],
  "6": [[[[75, 5], [45, 10], [20, 45], [18, 75], [35, 98], [65, 98], [82, 75], [70, 52], [40, 50], [20, 70]]]],
  "7": [[[[10, 0], [90, 0], [35, 100]]], [[[10, 0], [90, 0], [35, 100]], [[30, 50], [75, 50]]], [[[10, 10], [10, 0], [90, 0], [45, 100]]]],
  "8": [[[[70, 15], [50, 0], [25, 12], [30, 38], [70, 60], [78, 85], [50, 100], [20, 85], [30, 60], [70, 38], [75, 12], [50, 0]]],
        [[...ellipse(50, 25, 28, 25, 90, 360, 14)], [...ellipse(50, 75, 34, 25, -90, 360, 14)]]],
  "9": [[[[80, 30], [65, 5], [35, 5], [20, 25], [35, 50], [65, 50], [80, 30], [80, 60], [70, 100]]],
        [[[80, 25], [65, 3], [35, 3], [20, 25], [35, 48], [65, 48], [80, 25]], [[80, 20], [78, 100]]]],
  A: [[[[10, 100], [50, 0], [90, 100]], [[28, 60], [72, 60]]]],
  B: [[[[20, 0], [20, 100]], [[20, 0], [65, 5], [75, 25], [60, 48], [20, 50], [70, 55], [82, 78], [65, 98], [20, 100]]]],
  C: [[ellipse(55, 50, 42, 50, -40, -280, 18)]],
  D: [[[[20, 0], [20, 100]], [[20, 0], [60, 5], [85, 35], [85, 65], [60, 95], [20, 100]]]],
  E: [[[[85, 0], [15, 0], [15, 100], [85, 100]], [[15, 50], [70, 50]]], [[[15, 0], [15, 100]], [[15, 0], [85, 0]], [[15, 50], [70, 50]], [[15, 100], [85, 100]]]],
  F: [[[[85, 0], [15, 0], [15, 100]], [[15, 50], [70, 50]]], [[[15, 0], [15, 100]], [[15, 0], [85, 0]], [[15, 50], [70, 50]]]],
  G: [[[[85, 15], [60, 0], [30, 5], [10, 40], [15, 80], [45, 100], [80, 90], [85, 60], [55, 60]]]],
  H: [[[[15, 0], [15, 100]], [[85, 0], [85, 100]], [[15, 50], [85, 50]]]],
  I: [[[[50, 0], [50, 100]]], [[[25, 0], [75, 0]], [[50, 0], [50, 100]], [[25, 100], [75, 100]]]],
  J: [[[[75, 0], [75, 75], [60, 98], [35, 98], [20, 75]]], [[[40, 0], [95, 0]], [[75, 0], [75, 75], [60, 98], [35, 98], [20, 75]]]],
  K: [[[[20, 0], [20, 100]], [[80, 0], [20, 55], [80, 100]]], [[[20, 0], [20, 100]], [[80, 0], [20, 55]], [[40, 42], [80, 100]]]],
  L: [[[[20, 0], [20, 100], [85, 100]]]],
  M: [[[[10, 100], [15, 0], [50, 60], [85, 0], [90, 100]]]],
  N: [[[[15, 100], [15, 0], [85, 100], [85, 0]]], [[[15, 100], [15, 0]], [[15, 0], [85, 100], [85, 0]]]],
  O: [[ellipse(50, 50, 45, 50, -90, -360)]],
  P: [[[[20, 100], [20, 0], [65, 5], [80, 25], [65, 48], [20, 50]]], [[[20, 0], [20, 100]], [[20, 0], [65, 5], [80, 25], [65, 48], [20, 50]]]],
  Q: [[ellipse(50, 50, 45, 50, -90, -360), [[60, 70], [92, 100]]]],
  R: [[[[20, 0], [20, 100]], [[20, 0], [65, 5], [80, 25], [65, 48], [20, 50], [85, 100]]], [[[20, 100], [20, 0], [65, 5], [80, 25], [65, 48], [20, 50], [85, 100]]]],
  S: [[[[85, 12], [55, 0], [25, 8], [18, 28], [40, 45], [70, 55], [85, 75], [70, 95], [40, 100], [12, 88]]]],
  T: [[[[10, 0], [90, 0]], [[50, 0], [50, 100]]]],
  U: [[[[15, 0], [15, 70], [35, 98], [65, 98], [85, 70], [85, 0]]]],
  V: [[[[10, 0], [50, 100], [90, 0]]]],
  W: [[[[5, 0], [25, 100], [50, 40], [75, 100], [95, 0]]]],
  X: [[[[15, 0], [85, 100]], [[85, 0], [15, 100]]]],
  Y: [[[[15, 0], [50, 50]], [[85, 0], [50, 50], [50, 100]]], [[[15, 0], [50, 50], [85, 0]], [[50, 50], [50, 100]]]],
  Z: [[[[15, 0], [85, 0], [15, 100], [85, 100]]]],
  "-": [[[[0, 50], [100, 50]]]],
  "/": [[[[85, 0], [15, 100]]]],
};
const DIGITS = new Set("0123456789".split(""));
const LETTERS = new Set("ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""));

// ---------------------------------------------------------------- $P core
function toPoints(strokes) {
  const pts = [];
  strokes.forEach((s, id) => s.forEach(([x, y]) => pts.push({ x, y, id })));
  return pts;
}
function pathLength(pts) {
  let d = 0;
  for (let i = 1; i < pts.length; i++) if (pts[i].id === pts[i - 1].id) d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return d;
}
function resample(points, n) {
  const pts = points.map((p) => ({ ...p }));
  const I = pathLength(pts) / (n - 1);
  if (I === 0) return Array.from({ length: n }, () => ({ ...pts[0] }));
  let D = 0;
  const out = [{ ...pts[0] }];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].id === pts[i - 1].id) {
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (D + d >= I && d > 0) {
        const t = (I - D) / d;
        const q = { x: pts[i - 1].x + t * (pts[i].x - pts[i - 1].x), y: pts[i - 1].y + t * (pts[i].y - pts[i - 1].y), id: pts[i].id };
        out.push(q);
        pts.splice(i, 0, q);
        D = 0;
      } else D += d;
    }
  }
  while (out.length < n) out.push({ ...pts[pts.length - 1] });
  return out.slice(0, n);
}
function scale(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  pts.forEach((p) => { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); });
  const w = maxX - minX, h = maxY - minY, size = Math.max(w, h) || 1;
  // 2-D shapes are stretched to a square (handles narrow / wide handwriting);
  // 1-D shapes (|, -, /) keep their proportions so they stay distinct.
  if (Math.min(w, h) / size > 0.3) return pts.map((p) => ({ x: (p.x - minX) / w, y: (p.y - minY) / h, id: p.id }));
  return pts.map((p) => ({ x: (p.x - minX) / size, y: (p.y - minY) / size, id: p.id }));
}
function translate(pts) {
  const c = pts.reduce((a, p) => ({ x: a.x + p.x / pts.length, y: a.y + p.y / pts.length }), { x: 0, y: 0 });
  return pts.map((p) => ({ x: p.x - c.x, y: p.y - c.y, id: p.id }));
}
function normalize(strokes) { return translate(scale(resample(toPoints(strokes), N))); }
function cloudDistance(a, b, start) {
  const matched = new Array(N).fill(false);
  let sum = 0, i = start;
  do {
    let min = Infinity, idx = -1;
    for (let j = 0; j < N; j++) if (!matched[j]) { const d = (a[i].x - b[j].x) ** 2 + (a[i].y - b[j].y) ** 2; if (d < min) { min = d; idx = j; } }
    matched[idx] = true;
    const w = 1 - ((i - start + N) % N) / N;
    sum += w * Math.sqrt(min);
    i = (i + 1) % N;
  } while (i !== start);
  return sum;
}
function greedyMatch(a, b) {
  const step = Math.floor(Math.pow(N, 0.5));
  let min = Infinity;
  for (let i = 0; i < N; i += step) min = Math.min(min, cloudDistance(a, b, i), cloudDistance(b, a, i));
  return min;
}

let TEMPLATES = null;
function learned() { try { return JSON.parse(localStorage.getItem(LEARN_KEY) || "{}"); } catch { return {}; } }
function buildTemplates() {
  TEMPLATES = [];
  Object.entries(T).forEach(([ch, list]) => list.forEach((strokes) => TEMPLATES.push({ ch, pts: normalize(strokes) })));
  Object.entries(learned()).forEach(([ch, list]) => list.forEach((strokes) => TEMPLATES.push({ ch, pts: normalize(strokes), user: true })));
}
export function learn(ch, strokes) {
  const data = learned();
  data[ch] = [...(data[ch] || []), strokes].slice(-6);
  try { localStorage.setItem(LEARN_KEY, JSON.stringify(data)); } catch {}
  buildTemplates();
}
export function forgetLearning() { try { localStorage.removeItem(LEARN_KEY); } catch {} buildTemplates(); }

/** strokes: [[[x,y],...], ...] in any coordinate space. Returns [{ch, score}] best first. */
export function recognize(strokes, mode = "all") {
  if (!TEMPLATES) buildTemplates();
  const pts = strokes.flat();
  if (!pts.length) return [];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  if (Math.max(w, h) < 12) return [{ ch: ".", score: 1 }];
  const cand = normalize(strokes);
  const best = {};
  for (const t of TEMPLATES) {
    if (mode === "digits" && !(DIGITS.has(t.ch) || t.ch === "-" || t.ch === "/")) continue;
    if (mode === "letters" && !LETTERS.has(t.ch)) continue;
    let d = greedyMatch(cand, t.pts);
    if (t.user) d *= 0.92; // prefer what this user taught
    if (best[t.ch] === undefined || d < best[t.ch]) best[t.ch] = d;
  }
  if (mode !== "letters") best["."] = Infinity;
  return Object.entries(best).filter(([, d]) => isFinite(d)).map(([ch, d]) => ({ ch, score: d })).sort((a, b) => a.score - b.score);
}

// ---------------------------------------------------------------- pad UI
/**
 * Opens a handwriting pad. mode: "digits" | "letters" | "all".
 * onDone(text) receives the final text; nothing is written until the user taps "Use this".
 */
export function openHandwritingPad({ title = "Write here", initial = "", mode = "all", onDone }) {
  const m = modal({
    title: `${icon("pen")} ${esc(title)}`,
    body: `
      <div class="stack">
        <div class="chips" role="group" aria-label="What are you writing?">
          <button class="chip sm ${mode === "digits" ? "on" : ""}" data-mode="digits">123 Numbers</button>
          <button class="chip sm ${mode === "letters" ? "on" : ""}" data-mode="letters">ABC Letters</button>
          <button class="chip sm ${mode === "all" ? "on" : ""}" data-mode="all">Both</button>
        </div>
        <div class="hw-out" aria-live="polite"><span data-text></span><span class="caret"></span></div>
        <div class="chips hw-cands" data-cands aria-label="Did you mean"></div>
        <div class="hw-pad"><canvas aria-label="Handwriting area"></canvas><div class="guide"></div>
          <div class="ph">Write ONE letter or number at a time with your finger or pen.<br>It is read automatically when you stop.</div></div>
        <div class="btn-row">
          <button class="btn" data-space>${icon("space")} Space</button>
          <button class="btn" data-bksp>${icon("backspace")} Delete</button>
          <button class="btn btn-danger" data-clear>${icon("x")} Clear all</button>
        </div>
        <div class="hint">English capital letters and numbers. Wrong letter? Tap the right one above the pad — the app learns your handwriting.</div>
      </div>`,
    foot: `<button class="btn" data-close>${icon("x")} Cancel</button><button class="btn btn-primary" data-done>${icon("check")} Use this</button>`,
    size: "",
  });
  const el = m.el;
  const canvas = el.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  let text = String(initial || "");
  let strokes = [], cur = null, timer = null, last = null;
  const textEl = el.querySelector("[data-text]");
  const candEl = el.querySelector("[data-cands]");
  const ph = el.querySelector(".ph");

  function fit() {
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = r.width * dpr; canvas.height = r.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 5; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--text").trim() || "#222";
  }
  setTimeout(fit, 20);
  const paintText = () => { textEl.textContent = text; };
  paintText();

  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault(); canvas.setPointerCapture(e.pointerId);
    clearTimeout(timer); ph.hidden = true;
    cur = [pos(e)]; strokes.push(cur);
    ctx.beginPath(); ctx.moveTo(...cur[0]); ctx.lineTo(cur[0][0] + 0.1, cur[0][1] + 0.1); ctx.stroke();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!cur) return;
    const p = pos(e); const prev = cur[cur.length - 1];
    if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 1.5) return;
    cur.push(p);
    ctx.beginPath(); ctx.moveTo(...prev); ctx.lineTo(...p); ctx.stroke();
  });
  const end = () => { if (!cur) return; cur = null; clearTimeout(timer); timer = setTimeout(commit, 750); };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);

  function commit() {
    if (!strokes.length) return;
    const res = recognize(strokes, mode);
    if (res.length) {
      text += res[0].ch;
      last = { strokes: strokes.map((s) => s.slice()), pos: text.length - 1, cands: res.slice(0, 6) };
      showCands();
    }
    strokes = [];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    paintText();
  }
  function showCands() {
    if (!last) { candEl.innerHTML = ""; return; }
    candEl.innerHTML = `<span class="muted small" style="align-self:center">Not right? Tap:</span>` +
      last.cands.slice(1, 6).map((c) => `<button class="chip cand" data-cand="${esc(c.ch)}">${esc(c.ch)}</button>`).join("");
    candEl.querySelectorAll("[data-cand]").forEach((b) => b.addEventListener("click", () => {
      const ch = b.dataset.cand;
      text = text.slice(0, last.pos) + ch + text.slice(last.pos + 1);
      if (ch !== ".") learn(ch, last.strokes);
      last = null; candEl.innerHTML = ""; paintText();
    }));
  }
  el.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => {
    mode = b.dataset.mode;
    el.querySelectorAll("[data-mode]").forEach((x) => x.classList.toggle("on", x === b));
  }));
  el.querySelector("[data-space]").addEventListener("click", () => { commit(); text += " "; last = null; showCands(); paintText(); });
  el.querySelector("[data-bksp]").addEventListener("click", () => { strokes = []; ctx.clearRect(0, 0, canvas.width, canvas.height); text = text.slice(0, -1); last = null; showCands(); paintText(); });
  el.querySelector("[data-clear]").addEventListener("click", () => { strokes = []; ctx.clearRect(0, 0, canvas.width, canvas.height); text = ""; last = null; showCands(); paintText(); });
  el.querySelector("[data-done]").addEventListener("click", () => { clearTimeout(timer); commit(); m.close(); onDone && onDone(text); });
  return m;
}
