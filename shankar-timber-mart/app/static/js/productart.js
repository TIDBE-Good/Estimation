// Picture helpers for choosing a customer's requirement: simple drawn pictures of each kind of product,
// colour swatches and size outlines. Everything is drawn in SVG/CSS, so it works offline and needs no photos.

// ---------------------------------------------------------------- colour helpers
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => Math.max(0, Math.min(255, v + amt));
  return "#" + [ch(n >> 16), ch((n >> 8) & 255), ch(n & 255)].map((v) => v.toString(16).padStart(2, "0")).join("");
}
const svg = (inner) => `<svg viewBox="0 0 120 90" class="art" aria-hidden="true" focusable="false"><rect width="120" height="90" rx="10" fill="#F4ECDF"/>${inner}</svg>`;
const grain = (x1, x2, ys, c) => ys.map((y, k) => `<path d="M${x1} ${y} q${(x2 - x1) / 4} ${k % 2 ? 3 : -3} ${(x2 - x1) / 2} 0 t${(x2 - x1) / 2} 0" stroke="${c}" stroke-width="1.2" fill="none" opacity=".55"/>`).join("");

// ---------------------------------------------------------------- drawings
function planks(c) {
  const d = shade(c, -45), l = shade(c, 25);
  return svg([[16, 54], [22, 37], [28, 20]].map(([x, y]) =>
    `<rect x="${x}" y="${y}" width="74" height="15" rx="2" fill="${c}" stroke="${d}"/>${grain(x + 3, x + 70, [y + 5, y + 10], d)}
     <rect x="${x + 74}" y="${y}" width="10" height="15" rx="2" fill="${l}" stroke="${d}"/>
     <ellipse cx="${x + 79}" cy="${y + 7.5}" rx="2.5" ry="4" fill="none" stroke="${d}" opacity=".7"/>`).join(""));
}

function logs(c = "#A8692E") {
  const d = shade(c, -45), l = shade(c, 35);
  return svg([[34, 62], [62, 62], [90, 62], [48, 38], [76, 38]].map(([x, y]) =>
    `<circle cx="${x}" cy="${y}" r="13" fill="${l}" stroke="${d}" stroke-width="2"/>
     <circle cx="${x}" cy="${y}" r="8" fill="none" stroke="${d}" opacity=".6"/><circle cx="${x}" cy="${y}" r="3.5" fill="none" stroke="${d}" opacity=".6"/>`).join(""));
}

/** A board seen at an angle: face colour, edge drawn as layers (plywood) or plain (MDF). */
function sheet(face, { layers = 5, edge = "#E3C28E", grainOn = true, extra = "", curve = false } = {}) {
  const d = shade(face, -50);
  const top = curve ? `<path d="M14 40 Q60 16 104 34 L104 44 Q60 26 14 50 Z" fill="${face}" stroke="${d}"/>`
    : `<polygon points="14,38 78,22 106,40 42,58" fill="${face}" stroke="${d}"/>`;
  if (curve) return svg(top + `<path d="M14 50 Q60 26 104 44 L104 52 Q60 34 14 58 Z" fill="${edge}" stroke="${d}"/>` + extra);
  const h = 10, step = h / layers;
  const stripes = Array.from({ length: layers }, (_, k) =>
    `<polygon points="42,${58 + k * step} 106,${40 + k * step} 106,${40 + (k + 1) * step} 42,${58 + (k + 1) * step}" fill="${k % 2 ? shade(edge, -30) : edge}"/>`).join("");
  return svg(`${top}${stripes}<polygon points="14,38 42,58 42,${58 + h} 14,${38 + h}" fill="${shade(edge, -15)}" stroke="${d}"/>
    <polygon points="42,58 106,40 106,${40 + h} 42,${58 + h}" fill="none" stroke="${d}"/>
    ${grainOn ? `<path d="M30 40 L86 25 M38 45 L94 30 M46 50 L100 36" stroke="${d}" opacity=".25"/>` : ""}${extra}`);
}

function door(fill, { panels = "panel", handle = "#C9A227", glass = false, frameOnly = false, pattern = "" } = {}) {
  const d = shade(fill, -55);
  if (frameOnly) return svg(`<path d="M36 84 V8 H84 V84" fill="none" stroke="${fill}" stroke-width="9"/><path d="M36 84 V8 H84 V84" fill="none" stroke="${d}" stroke-width="1"/>`);
  let inner = "";
  if (glass) inner = `<rect x="46" y="16" width="28" height="44" rx="2" fill="#BFE0F2" stroke="${d}"/><path d="M50 22 L58 16 M50 32 L66 18" stroke="#fff" stroke-width="2" opacity=".8"/>`;
  else if (panels === "panel") inner = `<rect x="46" y="16" width="28" height="26" rx="2" fill="none" stroke="${d}" opacity=".6"/><rect x="46" y="48" width="28" height="28" rx="2" fill="none" stroke="${d}" opacity=".6"/>`;
  else if (panels === "grooves") inner = [26, 40, 54, 68].map((y) => `<path d="M46 ${y} H74" stroke="${d}" opacity=".55" stroke-width="1.5"/>`).join("");
  else if (panels === "grain") inner = grain(42, 78, [20, 32, 44, 56, 68], d);
  return svg(`<rect x="34" y="6" width="52" height="80" rx="3" fill="${shade(fill, -30)}"/><rect x="38" y="10" width="44" height="76" rx="2" fill="${fill}" stroke="${d}"/>
    ${pattern}${inner}<circle cx="76" cy="50" r="2.8" fill="${handle}"/><rect x="72" y="48.6" width="7" height="2.8" rx="1.4" fill="${handle}"/>`);
}

function windowArt(frame, sliding = false) {
  const d = shade(frame, -40);
  const pane = (x, w) => `<rect x="${x}" y="20" width="${w}" height="50" fill="#BFE0F2" stroke="${d}"/><path d="M${x + 5} 30 L${x + 15} 22 M${x + 5} 42 L${x + 22} 26" stroke="#fff" stroke-width="2" opacity=".8"/>`;
  return svg(`<rect x="16" y="12" width="88" height="66" rx="3" fill="${frame}" stroke="${d}"/>
    ${sliding ? pane(22, 42) + pane(58, 40) + `<rect x="56" y="20" width="4" height="50" fill="${frame}" stroke="${d}"/>` : pane(22, 36) + pane(62, 36)}
    <rect x="12" y="78" width="96" height="5" rx="2" fill="${d}"/>`);
}

const kitchen = () => svg(`<rect x="12" y="10" width="96" height="20" rx="2" fill="#E9DCC6" stroke="#8C6A45"/>
  <path d="M36 10 V30 M60 10 V30 M84 10 V30" stroke="#8C6A45"/><rect x="10" y="46" width="100" height="5" fill="#5B4A3C"/>
  <rect x="12" y="51" width="96" height="30" fill="#C98F55" stroke="#7A4E2D"/><path d="M36 51 V81 M60 51 V81 M84 51 V81" stroke="#7A4E2D"/>
  <rect x="64" y="41" width="18" height="5" rx="1" fill="#333"/><circle cx="69" cy="43.5" r="1.6" fill="#888"/><circle cx="77" cy="43.5" r="1.6" fill="#888"/>
  <rect x="20" y="42" width="16" height="4" rx="2" fill="#B8C4CC"/>`);
const wardrobe = () => svg(`<rect x="26" y="8" width="68" height="76" rx="3" fill="#C98F55" stroke="#7A4E2D"/>
  <path d="M48.7 8 V84 M71.3 8 V84" stroke="#7A4E2D"/><rect x="52" y="14" width="16" height="64" rx="2" fill="#D8ECF5" stroke="#7A4E2D"/>
  <rect x="44" y="40" width="2.5" height="12" rx="1" fill="#C9A227"/><rect x="73.5" y="40" width="2.5" height="12" rx="1" fill="#C9A227"/>`);
const tvUnit = () => svg(`<rect x="30" y="12" width="60" height="36" rx="3" fill="#2B2724"/><rect x="34" y="16" width="52" height="28" fill="#4F6D86"/>
  <rect x="56" y="48" width="8" height="8" fill="#2B2724"/><rect x="10" y="58" width="100" height="22" rx="3" fill="#C98F55" stroke="#7A4E2D"/>
  <path d="M43 58 V80 M77 58 V80" stroke="#7A4E2D"/>`);
const house = () => svg(`<polygon points="60,10 104,44 16,44" fill="#B5442C"/><rect x="24" y="44" width="72" height="38" fill="#F2E3C6" stroke="#8C6A45"/>
  <rect x="52" y="58" width="16" height="24" fill="#7A4E2D"/><rect x="31" y="52" width="14" height="12" fill="#BFE0F2" stroke="#8C6A45"/><rect x="75" y="52" width="14" height="12" fill="#BFE0F2" stroke="#8C6A45"/>`);
const office = () => svg(`<rect x="32" y="8" width="56" height="76" rx="2" fill="#8FA5B5" stroke="#4F6D86"/>
  ${[16, 30, 44, 58].map((y) => [40, 56, 72].map((x) => `<rect x="${x}" y="${y}" width="9" height="9" fill="#D8ECF5"/>`).join("")).join("")}
  <rect x="53" y="70" width="14" height="14" fill="#4F6D86"/>`);
const saw = () => svg(`<rect x="10" y="56" width="100" height="18" rx="4" fill="#C98F55" stroke="#7A4E2D"/>${grain(14, 106, [62, 68], "#7A4E2D")}
  <polygon points="30,52 92,26 96,34 34,58" fill="#C9CED2" stroke="#6B7680"/><path d="M34 58 l3 -4 l3 3 l3 -4 l3 3 l3 -4 l3 3 l3 -4 l3 3 l3 -4 l3 3 l3 -4 l3 3 l3 -4 l3 3 l3 -4 l3 3 l3 -4 l3 3 l3 -4" stroke="#6B7680" fill="none"/>
  <rect x="88" y="18" width="20" height="16" rx="5" fill="#B5442C" transform="rotate(-22 98 26)"/>`);
const planer = () => svg(`<rect x="10" y="62" width="100" height="14" rx="3" fill="#E3C28E" stroke="#8C6A45"/>
  <polygon points="28,60 92,60 86,40 34,40" fill="#4F6D86" stroke="#2E4252"/><rect x="40" y="26" width="12" height="16" rx="5" fill="#B5442C"/><rect x="70" y="30" width="10" height="12" rx="4" fill="#B5442C"/>
  <path d="M94 58 q10 -6 6 -16 q-4 8 -10 6" fill="#E3C28E" stroke="#8C6A45"/>`);
const truck = () => svg(`<rect x="10" y="26" width="62" height="38" rx="3" fill="#D39A5B" stroke="#7A4E2D"/>
  <path d="M72 38 H94 L106 52 V64 H72 Z" fill="#4F6D86" stroke="#2E4252"/><rect x="78" y="42" width="14" height="10" fill="#BFE0F2"/>
  <circle cx="30" cy="68" r="8" fill="#2B2724"/><circle cx="30" cy="68" r="3" fill="#aaa"/><circle cx="88" cy="68" r="8" fill="#2B2724"/><circle cx="88" cy="68" r="3" fill="#aaa"/>`);
const boxes = () => svg(`<rect x="20" y="50" width="30" height="30" fill="#D39A5B" stroke="#7A4E2D"/><rect x="50" y="50" width="30" height="30" fill="#C98F55" stroke="#7A4E2D"/>
  <rect x="35" y="20" width="30" height="30" fill="#E3C28E" stroke="#7A4E2D"/><path d="M96 70 V22 M88 32 L96 20 L104 32" stroke="#2E7D4F" stroke-width="5" fill="none" stroke-linecap="round"/>`);
const helmet = () => svg(`<path d="M26 60 A34 34 0 0 1 94 60 Z" fill="#E8B923" stroke="#A07C10"/><rect x="18" y="58" width="84" height="9" rx="4" fill="#E8B923" stroke="#A07C10"/>
  <rect x="55" y="26" width="10" height="32" rx="4" fill="#F4D35E"/>`);
const tools = () => svg(`<rect x="56" y="10" width="8" height="74" rx="3" fill="#6B7680" transform="rotate(40 60 47)"/><circle cx="35" cy="22" r="11" fill="none" stroke="#6B7680" stroke-width="7" transform="rotate(40 60 47)"/>
  <rect x="56" y="14" width="8" height="40" rx="2" fill="#B5442C" transform="rotate(-40 60 47)"/><rect x="58.5" y="52" width="3" height="30" fill="#C9CED2" transform="rotate(-40 60 47)"/>`);
const coin = () => svg(`<circle cx="60" cy="45" r="30" fill="#E8B923" stroke="#A07C10" stroke-width="3"/><text x="60" y="58" text-anchor="middle" font-size="36" font-weight="700" fill="#7A5A08" font-family="sans-serif">₹</text>`);
const doorFrame = () => door("#A8692E", { frameOnly: true });

// ---------------------------------------------------------------- what each product looks like
const WOOD = { mahogany: "#8B3A2B", "white sal": "#C9A27A", meranti: "#A0523D", padauk: "#B5442C", "burma teak": "#A8692E", "african teak": "#8F5A2A",
  teak: "#A8692E", pine: "#E2C28B", maple: "#E8CFA0", beech: "#D9B28A", ash: "#E6D3B3", oak: "#C49A62", sal: "#C9A27A" };
const woodColour = (name) => { const n = name.toLowerCase(); const k = Object.keys(WOOD).find((w) => n.includes(w)); return k ? WOOD[k] : "#B98552"; };

const RULES = [
  [/window frame/i, () => windowArt("#A8692E")],
  [/frame making/i, () => doorFrame()],
  [/door making/i, () => door("#A8692E", { panels: "grain" })],
  [/cutting/i, saw], [/planing/i, planer],
  [/transport/i, truck], [/loading/i, boxes], [/labour/i, helmet], [/installation/i, tools], [/other charge/i, coin],
  [/waterproof plywood/i, () => sheet("#D9B98A", { extra: `<path d="M92 12 q7 10 0 14 q-7 -4 0 -14z" fill="#3B8FD0"/>` })],
  [/pvc plywood/i, () => sheet("#F6F4EF", { edge: "#E8E4DA", grainOn: false })],
  [/rubberwood/i, () => sheet("#E2C28B", { extra: `<path d="M34 42 l6 -2 l-3 4 M52 38 l6 -2 l-3 4 M70 33 l6 -2 l-3 4" stroke="#8C6A45" fill="none"/>` })],
  [/flexi/i, () => sheet("#E2C28B", { curve: true })],
  [/film faced|shuttering/i, () => sheet("#5A3A22", { edge: "#D9B98A", grainOn: false })],
  [/birch/i, () => sheet("#EEDFC2", { layers: 9, edge: "#F0DDB7" })],
  [/prelam/i, () => sheet("#FAFAF7", { layers: 1, edge: "#B98552", grainOn: false })],
  [/mdf/i, () => sheet("#B98552", { layers: 1, edge: "#A87745", grainOn: false })],
  [/laminate$|decorative laminate/i, () => svg(`<rect x="22" y="14" width="56" height="64" rx="3" fill="#7E8E9A" transform="rotate(-8 50 46)"/>
     <rect x="34" y="12" width="56" height="64" rx="3" fill="#E3D5BE" stroke="#8C6A45" transform="rotate(4 62 44)"/><rect x="44" y="16" width="56" height="64" rx="3" fill="#A8692E" stroke="#6E4520"/>${grain(46, 98, [26, 38, 50, 62, 72], "#6E4520")}`)],
  [/veneer$|decorative veneer/i, () => svg(`<rect x="20" y="14" width="80" height="62" rx="3" fill="#C98F55" stroke="#7A4E2D"/>${grain(22, 98, [22, 32, 42, 52, 62, 70], "#7A4E2D")}
     <path d="M100 14 q10 31 0 62" fill="#B07840" stroke="#7A4E2D"/>`)],
  [/plywood/i, () => sheet("#D9B98A")],
  [/veneer door|engineered wooden/i, () => door("#A8692E", { panels: "grain" })],
  [/laminate door/i, () => door("#8E9AA4", { panels: "grooves" })],
  [/foil door/i, () => door("#B98552", { panels: "panel" })],
  [/membrane door/i, () => door("#EDE6DA", { panels: "panel", handle: "#8C8C8C" })],
  [/uv printed|printed door/i, () => door("#E9DCC6", { panels: "none", pattern: `<path d="M44 20 q16 12 32 0 M44 40 q16 12 32 0 M44 60 q16 12 32 0" stroke="#B5442C" stroke-width="2" fill="none" opacity=".7"/>` })],
  [/flush door/i, () => door("#D9B98A", { panels: "none" })],
  [/wpc door - painted/i, () => door("#7F9C8A", { panels: "panel" })],
  [/wpc door frame/i, () => door("#B9B4A8", { frameOnly: true })],
  [/wpc door/i, () => door("#F4F2EC", { panels: "grooves", handle: "#8C8C8C" })],
  [/upvc door/i, () => door("#F4F2EC", { glass: true, handle: "#8C8C8C" })],
  [/aluminium door/i, () => door("#5E6870", { glass: true, handle: "#C9CED2" })],
  [/hybrid/i, () => door("#A8692E", { glass: true, handle: "#C9CED2" })],
  [/upvc window/i, () => windowArt("#F4F2EC")],
  [/aluminium window/i, () => windowArt("#5E6870", true)],
  [/kitchen/i, kitchen], [/wardrobe/i, wardrobe], [/tv unit/i, tvUnit], [/home/i, house], [/office/i, office],
  [/door/i, () => door("#A8692E")], [/window/i, () => windowArt("#F4F2EC")],
];

const CATEGORY_RULES = [
  [/timber service|service/i, saw], [/ply|mdf|board|laminate/i, () => sheet("#D9B98A")], [/timber|wood/i, () => logs()],
  [/window/i, () => windowArt("#F4F2EC")], [/door/i, () => door("#A8692E")], [/interior|kitchen/i, kitchen], [/charge|transport/i, truck],
];

/** Picture for a product (by its name, then its category). */
export function productArt(p, category) {
  const name = String(p?.name || "");
  const rule = RULES.find(([re]) => re.test(name));
  if (rule) return rule[1]();
  if (/timber/i.test(category?.name || "") || /hardwood|softwood/i.test(p?.subcategory || "")) return planks(woodColour(name));
  return categoryArt(category || { name });
}

/** Picture for a product type (category). */
export function categoryArt(c) {
  const name = String(c?.name || "");
  const rule = CATEGORY_RULES.find(([re]) => re.test(name));
  return rule ? rule[1]() : svg(`<rect x="34" y="24" width="52" height="44" rx="4" fill="#D39A5B" stroke="#7A4E2D"/><path d="M34 36 H86 M60 24 V36" stroke="#7A4E2D"/>`);
}

// ---------------------------------------------------------------- colours
const woodBg = (c) => `repeating-linear-gradient(100deg, ${shade(c, -28)} 0 2px, transparent 2px 11px), repeating-linear-gradient(96deg, ${shade(c, 18)} 0 5px, ${c} 5px 14px)`;
const COLOURS = {
  "natural wood": ["#C9A27A", "wood", "இயற்கை மரம்"], natural: ["#C9A27A", "wood", "இயற்கை"], teak: ["#A8692E", "wood", "தேக்கு"],
  walnut: ["#5C3A21", "wood", "வால்நட்"], oak: ["#C49A62", "wood", "ஓக்"], mahogany: ["#8B3A2B", "wood", "மஹோகனி"],
  "wood finish": ["#B98552", "wood", "மர நிறம்"], woodgrain: ["#B98552", "wood", "மர நிறம்"], "wood grain": ["#B98552", "wood", "மர நிறம்"],
  white: ["#FFFFFF", "", "வெள்ளை"], "plain white": ["#FFFFFF", "", "வெள்ளை"], ivory: ["#F3EBD3", "", "தந்தம்"], cream: ["#F2E3C6", "", "க்ரீம்"],
  beige: ["#D8C3A0", "", "பழுப்பு வெள்ளை"], grey: ["#8E959B", "", "சாம்பல்"], gray: ["#8E959B", "", "சாம்பல்"], black: ["#1F1F1F", "", "கருப்பு"],
  brown: ["#6E4520", "", "பழுப்பு"], bronze: ["#8C6A3F", "metal", "வெண்கலம்"], red: ["#B3261E", "", "சிவப்பு"], maroon: ["#6D1A1A", "", "அரக்கு"],
  blue: ["#2F5D9E", "", "நீலம்"], green: ["#3E7B4F", "", "பச்சை"], yellow: ["#E8B923", "", "மஞ்சள்"], orange: ["#D9772B", "", "ஆரஞ்சு"], pink: ["#E59BB0", "", "இளஞ்சிவப்பு"],
};
export const COMMON_COLOURS = ["Natural wood", "Teak", "Walnut", "Oak", "Mahogany", "White", "Ivory", "Cream", "Beige", "Grey", "Black", "Brown", "Red", "Maroon", "Blue", "Green", "Yellow"];

/** CSS background for a colour name, or "" when it is not a colour we can show. */
export function colourBg(name) {
  const c = COLOURS[String(name || "").toLowerCase().trim()];
  if (!c) return "";
  const [hex, kind] = c;
  if (kind === "wood") return woodBg(hex);
  if (kind === "metal") return `linear-gradient(135deg, ${shade(hex, 40)}, ${hex} 45%, ${shade(hex, -30)})`;
  return `linear-gradient(160deg, ${shade(hex, 22)}, ${hex} 60%)`;
}
export const colourTa = (name) => COLOURS[String(name || "").toLowerCase().trim()]?.[2] || "";

// ---------------------------------------------------------------- sizes
/** An outline drawn to the proportions of a size like [8, 4]. */
export function sizeArt(a, b) {
  const W = 80, H = 60, k = Math.min(W / Math.max(a, b), H / Math.min(a, b));
  const w = Math.max(a, b) * k, h = Math.min(a, b) * k, x = (120 - w) / 2, y = (90 - h) / 2;
  return `<svg viewBox="0 0 120 90" class="art" aria-hidden="true" focusable="false"><rect width="120" height="90" rx="10" fill="#F4ECDF"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="#E3C28E" stroke="#7A4E2D" stroke-width="2"/>
    <text x="60" y="${y - 3}" text-anchor="middle" font-size="9" fill="#5B4A3C" font-family="sans-serif">${Math.max(a, b)}</text>
    <text x="${x - 4}" y="${y + h / 2 + 3}" text-anchor="end" font-size="9" fill="#5B4A3C" font-family="sans-serif">${Math.min(a, b)}</text></svg>`;
}

/** Usual sizes (feet) by kind of product, used when the catalogue has none for the chosen product. */
export function usualSizes(productName = "", categoryName = "") {
  const t = `${productName} ${categoryName}`.toLowerCase();
  if (/frame|service|charge|transport|labour|loading|install|turnkey|kitchen|wardrobe|tv unit/.test(productName.toLowerCase())) return [];
  if (/window/.test(productName.toLowerCase()) || (!productName && /window/.test(t))) return [[3, 3], [4, 3], [4, 4], [5, 4], [6, 4], [6, 5]];
  if (/door/.test(t)) return [[7, 3], [7, 3.5], [7, 4], [6.5, 3], [6.5, 2.5], [8, 4]];
  if (/ply|mdf|board|laminate|veneer/.test(t)) return [[8, 4], [8, 3], [7, 4], [7, 3], [6, 4], [6, 3]];
  return [];
}
