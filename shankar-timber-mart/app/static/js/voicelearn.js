// The voice assistant's memory (kept on the shop's server, shared by every user and device).
// recall(): a phrase the engine heard before and someone corrected → what it really meant.
// learn():  remember a new correction (heard → meant). vocabulary(): the shop's own words, refreshed each visit.
import { api } from "./api.js";

let mem = null, loadedAt = 0, loading = null;
const norm = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().slice(0, 120);
const key = (kind, heard) => `${kind}|${norm(heard)}`;

/** Loads the memory (again after 5 minutes, so what others taught today is used too). Never throws. */
export function loadMemory() {
  if (mem && Date.now() - loadedAt < 5 * 60 * 1000) return Promise.resolve(mem);
  if (loading) return loading;
  loading = api.get("/api/voice/memory").then((d) => {
    mem = { map: new Map(d.items.map((x) => [key(x.kind, x.heard), x.value])), vocab: d.vocabulary || {}, learned: d.learned || 0,
      values: d.items.reduce((acc, x) => ((acc[x.kind] = acc[x.kind] || new Set()).add(x.value), acc), {}) };
    loadedAt = Date.now();
    return mem;
  }).catch(() => mem || { map: new Map(), vocab: {}, values: {}, learned: 0 }).finally(() => { loading = null; });
  return loading;
}

/** What `heard` meant last time it was corrected (for this kind of answer), or null. */
export const recall = (kind, heard) => (mem ? mem.map.get(key(kind, heard)) ?? null : null);

/** The shop's own words for a kind of answer: customer names / cities, plus values learned for it. */
export const vocabulary = (kind) => [...new Set([...(mem?.vocab?.[kind] || []), ...(mem?.values?.[kind] || [])])];

/** Remembers a correction for everyone (fire-and-forget; also used at once on this device). */
export function learn(kind, heard, value, lang) {
  const h = norm(heard);
  if (!h || !value || norm(value) === h) return;
  if (mem) { mem.map.set(key(kind, heard), value); (mem.values[kind] = mem.values[kind] || new Set()).add(value); }
  api.post("/api/voice/learn", { kind, heard, value, lang }).catch(() => {});
}
