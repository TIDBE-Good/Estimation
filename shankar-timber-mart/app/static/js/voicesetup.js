// "Mic & voice" (opened from every voice panel): which microphone to listen to, with a live level and a hearing test,
// English and Tamil heard together, and the voices that read aloud — Indian English and Tamil voices first.
// Kept on this device (each computer has its own microphones and voices).
import { icon } from "./icons.js";
import { esc, modal } from "./ui.js";
import { startListening } from "./assistant.js";
import { bothLanguages, chooseMic, chosenMic, listMics, openMic, ownMic, releaseMic, setBothLanguages, watchLevel } from "./mic.js";
import { chooseVoice, chosenVoice, isIndianVoice, pickVoice, utterance, voiceLabel, voicesFor } from "./voiceout.js";

const SAMPLE = {
  "en-IN": "Hello! Your estimate is ready: 10 sheets of 18 mm plywood, 8 x 4 ft. The total is ₹28,160.",
  "ta-IN": "வணக்கம்! உங்கள் மதிப்பீடு தயார். மொத்தம் இருபத்தெட்டாயிரத்து நூற்று அறுபது ரூபாய்.",
};

export function openVoiceSetup({ onClose } = {}) {
  const own = ownMic();
  let stream = null, unwatch = null, test = null, closed = false;
  const m = modal({
    title: `${icon("mic")} Mic &amp; voice <small class="ta" lang="ta" style="display:inline">மைக் &amp; குரல்</small>`,
    body: `
      <section class="vs-sec" aria-labelledby="vs-mic-h">
        <h3 id="vs-mic-h">${icon("mic")} Microphone</h3>
        ${own ? `<div class="field"><label for="vs-mic">Listen to</label><select class="input" id="vs-mic" data-mic-pick><option value="">Computer's default microphone</option></select></div>`
          : `<p class="small muted" style="margin:0 0 10px">This browser listens to the computer's default microphone. To use another one, choose it in Windows:
              Settings → System → Sound → Input. In Google Chrome you can pick it right here.</p>`}
        <div class="vs-meter" data-meter role="meter" aria-label="Microphone level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span></span></div>
        <div class="small muted vs-note" data-mic-note role="status">Opening the microphone…</div>
        <div class="btn-row" style="margin-top:10px"><button type="button" class="btn" data-test>${icon("mic")} Test hearing</button></div>
        <div class="vs-heard" data-heard hidden></div>
        ${own ? `<label class="check vs-both"><input type="checkbox" data-both ${bothLanguages() ? "checked" : ""}>
          <span><b>Hear English and Tamil together</b><br><span class="small muted">The customer can answer in either language, whichever is chosen on screen.</span></span></label>` : ""}
      </section>
      <section class="vs-sec" aria-labelledby="vs-voice-h">
        <h3 id="vs-voice-h">${icon("volume")} Voice that reads aloud</h3>
        <div data-voices></div>
      </section>`,
    foot: `<button type="button" class="btn btn-primary" data-close>${icon("check")} Done</button>`,
    onClose: () => {
      closed = true;
      unwatch?.(); unwatch = null;
      if (stream) { releaseMic(stream); stream = null; }
      test?.stop(); test = null;
      try { window.speechSynthesis?.cancel(); } catch {}
      window.speechSynthesis?.removeEventListener?.("voiceschanged", drawVoices);
      onClose && onClose();
    },
  });
  const el = m.el;
  const note = el.querySelector("[data-mic-note]");
  const meter = el.querySelector("[data-meter]");

  // ---------------------------------------------------------------- microphone + live level
  async function fillMics() {
    const sel = el.querySelector("[data-mic-pick]");
    if (!sel) return;
    const mics = await listMics();
    const want = chosenMic();
    sel.innerHTML = `<option value="">Computer's default microphone</option>` + mics.map((x) => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join("");
    sel.value = mics.some((x) => x.id === want) ? want : "";
  }
  async function startMeter() {
    unwatch?.(); unwatch = null;
    if (stream) { releaseMic(stream); stream = null; }
    note.textContent = "Opening the microphone…";
    try { stream = await openMic(); } catch (e) {
      note.textContent = e?.name === "NotAllowedError" ? "The microphone is blocked. Click the lock icon in the address bar, allow the microphone, then open this again."
        : "No microphone was found. Plug one in, or check it in Windows: Settings → System → Sound → Input.";
      return;
    }
    if (closed) { releaseMic(stream); stream = null; return; }
    fillMics();
    let heard = false, since = performance.now();
    note.textContent = "Speak — the bar moves when the microphone hears you.";
    unwatch = watchLevel(stream, (level, silent) => {
      meter.style.setProperty("--lvl", level.toFixed(3));
      meter.setAttribute("aria-valuenow", String(Math.round(level * 100)));
      if (silent) { note.textContent = "No sound is coming from this microphone. Check that it is not muted, or pick another one."; return; }
      if (level > 0.45 && !heard) { heard = true; note.textContent = "✓ Hearing you."; }
      if (!heard && performance.now() - since > 6000 && level > 0.02) {
        note.textContent = "Very quiet. Speak closer, or raise the microphone volume in Windows: Settings → System → Sound → Input.";
        since = Infinity;
      }
    });
  }
  el.querySelector("[data-mic-pick]")?.addEventListener("change", (e) => { chooseMic(e.target.value); startMeter(); });
  el.querySelector("[data-both]")?.addEventListener("change", (e) => setBothLanguages(e.target.checked));
  startMeter();

  // ---------------------------------------------------------------- hearing test
  const heardBox = el.querySelector("[data-heard]");
  const testBtn = el.querySelector("[data-test]");
  testBtn.addEventListener("click", () => {
    if (test) { test.stop(); return; }
    const lang = localStorage.getItem("stm_voice_lang") || "en-IN";
    const other = lang === "ta-IN" ? "en-IN" : "ta-IN";
    const name = (l) => (l === "ta-IN" ? "Tamil" : "English");
    heardBox.hidden = false;
    heardBox.innerHTML = `<div class="small muted">Say something, for example “ten sheets of eighteen mm plywood” or “என் பெயர் ரவி”.</div>`;
    testBtn.innerHTML = `${icon("micOff")} Stop`;
    test = startListening({
      lang, continuous: false, alsoLang: bothLanguages() ? other : "",
      onText: (fin, interim) => { heardBox.innerHTML = `<div><b>${esc([fin, interim].filter(Boolean).join(" ") || "…")}</b></div>`; },
      onError: () => {},
      onEnd: (fin, alts) => {
        test = null;
        testBtn.innerHTML = `${icon("mic")} Test hearing`;
        if (closed) return;
        const main = alts.filter((a) => !a.extra)[0], more = alts.filter((a) => a.extra)[0];
        const row = (l, a) => `<div class="vs-heard-row"><span class="badge info">${name(l)}</span> <b>${esc(a.text)}</b>${a.confidence ? ` <span class="tiny muted">${Math.round(a.confidence * 100)}% sure</span>` : ""}</div>`;
        heardBox.innerHTML = main || more ? `${main ? row(lang, main) : ""}${more ? row(other, more) : ""}`
          : `<div class="small">${fin ? `<b>${esc(fin)}</b>` : "Did not hear anything. Speak a little louder, or pick another microphone."}</div>`;
      },
    });
    if (!test) { testBtn.innerHTML = `${icon("mic")} Test hearing`; heardBox.innerHTML = `<div class="small">Voice input does not work in this browser. Use Google Chrome or Microsoft Edge.</div>`; }
  });

  // ---------------------------------------------------------------- voices
  const voicesBox = el.querySelector("[data-voices]");
  function voiceRow(lang, label) {
    const list = voicesFor(lang);
    const best = list[0];
    const want = chosenVoice(lang);
    const id = `vs-v-${lang}`;
    if (!list.length) {
      return `<div class="vs-voice"><label for="${id}">${label}</label><select class="input" id="${id}" disabled><option>No ${lang === "ta-IN" ? "Tamil" : "English"} voice on this computer</option></select>
        <button type="button" class="btn" disabled>${icon("volume")} Play</button></div>`;
    }
    return `<div class="vs-voice"><label for="${id}">${label}</label>
      <select class="input" id="${id}" data-voice="${lang}">
        <option value="">Automatic — ${esc(voiceLabel(best))}</option>
        ${list.map((v) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === want ? "selected" : ""}>${esc(voiceLabel(v))}</option>`).join("")}
      </select>
      <button type="button" class="btn" data-play="${lang}">${icon("volume")} Play</button></div>`;
  }
  function drawVoices() {
    if (closed) return;
    const en = pickVoice("en-IN"), ta = pickVoice("ta-IN");
    const tips = [];
    if (!isIndianVoice(en)) tips.push("an <b>English (India)</b> voice");
    if (!ta) tips.push("a <b>Tamil</b> voice");
    voicesBox.innerHTML = `${voiceRow("en-IN", "English")}${voiceRow("ta-IN", `தமிழ் <small class="muted">Tamil</small>`)}
      ${tips.length ? `<div class="warn-box small" style="margin-top:10px">${icon("info")}<div>For ${tips.join(" and ")}: open this app in <b>Microsoft Edge</b>
        (its Neerja, Prabhat, Pallavi and Valluvar voices sound the most natural), or add voices in Windows: Settings → Time &amp; language → Speech →
        Add voices → English (India) and Tamil (India). Then restart the browser.</div></div>`
        : `<div class="small muted" style="margin-top:8px">${icon("check")} Indian English and Tamil voices are ready on this computer.</div>`}`;
    voicesBox.querySelectorAll("[data-voice]").forEach((s) => s.addEventListener("change", () => { chooseVoice(s.dataset.voice, s.value); play(s.dataset.voice); }));
    voicesBox.querySelectorAll("[data-play]").forEach((b) => b.addEventListener("click", () => play(b.dataset.play)));
  }
  function play(lang) {
    const synth = window.speechSynthesis;
    if (!synth) return;
    try { synth.cancel(); synth.speak(utterance(SAMPLE[lang], lang, { rate: lang === "ta-IN" ? 0.95 : 0.92 })); } catch {}
  }
  drawVoices();
  window.speechSynthesis?.addEventListener?.("voiceschanged", drawVoices);
  return m;
}
