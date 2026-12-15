// Staff Settings: the employee's own details (same as My Account) and the company WhatsApp card.
import { isAdmin } from "../ui.js";
import { render as renderProfile } from "./profile.js";
import { mountSender } from "./wa_sender.js";

export async function render(ctx) {
  const { root } = ctx;
  if (isAdmin()) {   // the admin has the full Company Settings page
    location.replace(`#/admin/settings${ctx.query?.section ? `?section=${encodeURIComponent(ctx.query.section)}` : ""}`);
    return;
  }
  root.innerHTML = `<div data-me></div>
    <div class="card" style="margin-top:16px" id="whatsapp" data-wa-sender tabindex="-1"></div>`;
  await renderProfile({ ...ctx, root: root.querySelector("[data-me]") });
  const wa = root.querySelector("[data-wa-sender]");
  mountSender(wa);
  if (ctx.query?.section === "whatsapp") {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => {
      wa.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      wa.focus({ preventScroll: true });
      wa.classList.add("card-flash");
      setTimeout(() => wa.classList.remove("card-flash"), 2200);
    });
  }
}
