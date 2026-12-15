// Animated list: a framed list whose highlight ring glides (on a spring) to the row you point at or reach with the
// arrow keys, and whose rows pop in one after another when the list scrolls into view. Plain-JS, no framework.
//
// Markup (build it with listHtml below):
//   <div class="alist"><div class="alist-viewport" role="listbox" tabindex="0"><div class="alist-track">
//     <div class="alist-item${r.cls ? ` ${r.cls}` : ""}" role="option">…</div> …
//     <span class="alist-indicator"><span class="alist-ring"></span></span>
//   </div></div></div>
import { esc } from "./ui.js";

let uid = 0;

// rows: [{ lead (html), title, description, meta (html), attrs (html attributes), cls (extra class) }]
export function listHtml(rows, label = "") {
  return `
    <div class="alist">
      <div class="alist-viewport" role="listbox" tabindex="0"${label ? ` aria-label="${esc(label)}"` : ""}>
        <div class="alist-track">
          ${rows.map((r) => `
            <div class="alist-item${r.cls ? ` ${r.cls}` : ""}" role="option" aria-selected="false" id="alist-${++uid}" ${r.attrs || ""}>
              ${r.lead ? `<span class="alist-lead">${r.lead}</span>` : ""}
              <span class="alist-text">
                <span class="alist-title">${esc(r.title)}</span>
                ${r.description ? `<span class="alist-desc">${esc(r.description)}</span>` : ""}
              </span>
              ${r.meta ? `<span class="alist-meta">${r.meta}</span>` : ""}
            </div>`).join("")}
          <span class="alist-indicator" aria-hidden="true"><span class="alist-ring"></span></span>
        </div>
      </div>
    </div>`;
}

// Wire one .alist element. onChoose(itemElement, index) runs on click, Enter or Space.
export function animatedList(root, { onChoose, stagger = 0.05, entrance = true } = {}) {
  const viewport = root.querySelector(".alist-viewport");
  const items = [...root.querySelectorAll(".alist-item")];
  const indicator = root.querySelector(".alist-indicator");
  if (!viewport || !indicator || !items.length) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const m = { y: 0, h: 0, vy: 0, vh: 0, ty: 0, th: 0, ready: false };
  let selected = -1, raf = 0, last = 0, keyboard = false;

  // --- the highlight ring: a damped spring that follows the selected row ---
  const write = () => {
    indicator.style.transform = `translate3d(0, ${m.y.toFixed(2)}px, 0)`;
    indicator.style.height = `${m.h.toFixed(2)}px`;
  };
  const frame = (now) => {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    const omega = 30, zeta = 0.78, steps = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      m.vy += (omega * omega * (m.ty - m.y) - 2 * zeta * omega * m.vy) * h;
      m.vh += (omega * omega * (m.th - m.h) - 2 * zeta * omega * m.vh) * h;
      m.y += m.vy * h; m.h += m.vh * h;
    }
    const moving = Math.abs(m.ty - m.y) > 0.05 || Math.abs(m.th - m.h) > 0.05 || Math.abs(m.vy) + Math.abs(m.vh) > 0.5;
    if (!moving) { m.y = m.ty; m.h = m.th; m.vy = m.vh = 0; }
    write();
    if (moving) raf = requestAnimationFrame(frame);
  };
  const place = (snap) => {
    const item = items[selected];
    if (!item) { indicator.style.opacity = "0"; m.ready = false; return; }
    indicator.style.opacity = "1";
    m.ty = item.offsetTop; m.th = item.offsetHeight;
    if (snap || reduced || !m.ready) { m.y = m.ty; m.h = m.th; m.vy = m.vh = 0; m.ready = true; write(); return; }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  };
  const select = (i, snap = false) => {
    selected = i;
    items.forEach((it, k) => { it.setAttribute("aria-selected", k === i ? "true" : "false"); it.toggleAttribute("data-selected", k === i); });
    if (items[i]) viewport.setAttribute("aria-activedescendant", items[i].id); else viewport.removeAttribute("aria-activedescendant");
    place(snap);
  };

  // --- pointer, keyboard and focus ---
  items.forEach((it, i) => {
    it.addEventListener("pointerenter", () => { if (!keyboard) select(i); });
    it.addEventListener("click", () => { select(i); onChoose?.(it, i); });
  });
  root.addEventListener("pointermove", () => { keyboard = false; });
  root.addEventListener("pointerleave", () => { if (document.activeElement !== viewport) select(-1); });
  viewport.addEventListener("focus", () => { if (selected < 0) select(0, true); });
  viewport.addEventListener("blur", () => { if (!root.matches(":hover")) select(-1); });
  viewport.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const n = items.length;
    let next = null;
    if (e.key === "ArrowDown") next = selected < 0 ? 0 : Math.min(n - 1, selected + 1);
    else if (e.key === "ArrowUp") next = selected < 0 ? n - 1 : Math.max(0, selected - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else if ((e.key === "Enter" || e.key === " ") && selected >= 0) { e.preventDefault(); onChoose?.(items[selected], selected); return; }
    if (next === null) return;
    e.preventDefault(); keyboard = true; select(next);
    items[next].scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  });
  new ResizeObserver(() => place(true)).observe(root.querySelector(".alist-track"));

  // --- entrance: rows pop in one after another the first time the list is on screen ---
  if (!entrance || reduced || typeof IntersectionObserver === "undefined") return;
  items.forEach((it) => { it.dataset.state = "below"; });
  const gate = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    gate.disconnect();
    items.forEach((it, i) => { it.style.transitionDelay = `${(i * stagger).toFixed(3)}s`; it.dataset.state = "in"; });
    setTimeout(() => items.forEach((it) => { it.style.transitionDelay = ""; }), 700 + items.length * stagger * 1000);
  }, { rootMargin: "0px 0px -10% 0px" });
  gate.observe(root);
}

