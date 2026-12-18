'use strict';

// ---- State -------------------------------------------------------------
const state = {
  script: '',
  speed: 60, // scroll rate in px/sec
  fontSize: 44, // px
  mirror: false,
  view: 'edit', // 'edit' | 'prompt'
  playing: false,
  offset: 0, // current scroll offset (px)

  // ---- v1.1 ----
  voiceOn: false, // sound-activated scroll (mic gate)
  micSensitivity: 30, // 1..100 slider
  pauseMarkers: false, // sentence-end breath dots
  eyeLineOn: true, // the eye-line guide visibility (Line toggle)
  pinned: true, // \ud83d\udccc overlay mode; false = normal window behavior
  eyeLine: 25, // eye-line position, percent from top (15..50)
  history: [], // [{ text, ts }] newest first, max 10
  speaking: false, // live: is the mic currently hearing speech?
};

// ---- Elements ----------------------------------------------------------
const el = {
  panel: document.getElementById('panel'),
  viewToggle: document.getElementById('view-toggle'),
  mirrorToggle: document.getElementById('mirror-toggle'),
  voiceToggle: document.getElementById('voice-toggle'),
  pinToggle: document.getElementById('pin-toggle'),
  closeBtn: document.getElementById('close-btn'),
  editView: document.getElementById('edit-view'),
  promptView: document.getElementById('prompt-view'),
  scriptInput: document.getElementById('script-input'),
  scrollArea: document.getElementById('scroll-area'),
  scrollInner: document.getElementById('scroll-inner'),
  promptText: document.getElementById('prompt-text'),
  playpause: document.getElementById('playpause'),
  restart: document.getElementById('restart'),
  speedSlider: document.getElementById('speed-slider'),
  sizeSlider: document.getElementById('size-slider'),
  sensSlider: document.getElementById('sens-slider'),
  eyelineSlider: document.getElementById('eyeline-slider'),
  markersToggle: document.getElementById('markers-toggle'),
  micMeter: document.getElementById('mic-meter'),
  micMeterFill: document.getElementById('mic-meter-fill'),
  voiceMsg: document.getElementById('voice-msg'),
  historyPanel: document.getElementById('history-panel'),
  historyList: document.getElementById('history-list'),
  historyClear: document.getElementById('history-clear'),
};

// ---- Persistence (debounced) ------------------------------------------
let saveTimer = null;
function settingsPayload() {
  return {
    script: state.script,
    speed: state.speed,
    fontSize: state.fontSize,
    mirror: state.mirror,
    voiceOn: state.voiceOn,
    micSensitivity: state.micSensitivity,
    pauseMarkers: state.pauseMarkers,
    eyeLine: state.eyeLine,
    eyeLineOn: state.eyeLineOn,
    pinned: state.pinned,
    history: state.history,
  };
}
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    window.teleprompter.saveSettings(settingsPayload());
  }, 400);
}
// Flush the debounce on the way out so the last edit before quit is never
// lost (review F1). beforeunload runs before the renderer is torn down.
window.addEventListener('beforeunload', () => {
  clearTimeout(saveTimer);
  window.teleprompter.saveSettings(settingsPayload());
});

// ---- Rendering ---------------------------------------------------------
// Word-span rendering: each word becomes a <span class="word"> so any word
// can be clicked to jump the reader's eye-line onto it (the recover move).
// Built as a SINGLE innerHTML string for speed on long scripts; clicks are
// handled by ONE delegated listener on #prompt-text (see wiring), never per
// span. Paragraph breaks (blank lines) become <p>; single newlines become
// <br>. Sentence-ending words get a marker class the CSS reveals when the
// pause-markers toggle is on.
const SENTENCE_END = /[.!?…]["')\]]*$/;

function renderScriptToPrompt() {
  const text = state.script || '';
  const paras = text.split(/\n{2,}/);
  const html = [];

  for (const para of paras) {
    html.push('<p>');
    const lines = para.split('\n');
    for (let li = 0; li < lines.length; li++) {
      if (li > 0) html.push('<br>');
      const tokens = lines[li].split(/(\s+)/); // keep the whitespace runs
      for (const tok of tokens) {
        if (tok === '') continue;
        if (/^\s+$/.test(tok)) {
          html.push(' ');
          continue;
        }
        const endsSentence = SENTENCE_END.test(tok);
        const cls = endsSentence ? 'word sentence-end' : 'word';
        html.push('<span class="' + cls + '">' + escapeHtml(tok) + '</span>');
      }
    }
    html.push('</p>');
  }

  el.promptText.innerHTML = html.join('');
  applyPauseMarkers();
  recomputeMaxOffset();
}

function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function applyFontSize() {
  el.promptText.style.fontSize = state.fontSize + 'px';  recomputeMaxOffset();
}

function applyMirror() {
  el.scrollInner.classList.toggle('mirror', state.mirror);
  el.mirrorToggle.textContent = state.mirror ? 'Mirror ✓' : 'Mirror';
}

function applyPauseMarkers() {
  el.promptText.classList.toggle('markers', state.pauseMarkers);
  el.markersToggle.classList.toggle('active', state.pauseMarkers);
  applyEyeLineVisible();
}

function applyEyeLine() {
  // Drives the visual guide (CSS var) AND the scroll math (via eyeFraction).
  el.panel.style.setProperty('--eyeline', state.eyeLine + '%');
  el.eyelineSlider.value = state.eyeLine;
  paintRangeFill(el.eyelineSlider);
}

function eyeFraction() {
  return state.eyeLine / 100;
}

function applyOffset() {
  el.scrollInner.style.transform = `translateY(${-state.offset}px)`;
}

// ---- Position source-of-truth -----------------------------------------
// state.offset is the ONE source of truth for the reading position; the rAF
// loop advances it, and manual scroll / click-to-jump / paragraph nav all
// write to it through setOffset(). The container itself has overflow:hidden
// and is moved by transform, so there is no native scrollTop to keep in sync
// and no way for a manual scroll to "fight" the loop — pressing play always
// resumes from wherever offset currently sits.
function maxOffset() {
  return (
    el.scrollInner.scrollHeight - el.scrollArea.clientHeight * eyeFraction()
  );
}

function recomputeMaxOffset() {
  state.maxOffsetCache = maxOffset();
}
window.addEventListener('resize', recomputeMaxOffset);

function setOffset(next) {
  const max = Math.max(0, maxOffset());
  state.offset = Math.max(0, Math.min(next, max));
  applyOffset();
}

// ---- View switching ----------------------------------------------------
function setView(view) {
  state.view = view;
  const prompt = view === 'prompt';
  el.editView.classList.toggle('hidden', prompt);
  el.promptView.classList.toggle('hidden', !prompt);
  el.viewToggle.textContent = prompt ? '◀ Edit' : 'Prompt ▶';

  if (prompt) {
    // Snapshot the script into history on a meaningful Edit→Prompt switch,
    // then push the latest text into the prompter.
    snapshotHistory(el.scriptInput.value);
    state.script = el.scriptInput.value;
    renderScriptToPrompt();
    resetScrollToStart();
  } else {
    setPlaying(false);
    // Leaving prompt view tears down the mic gate but keeps the voiceOn
    // preference, so it re-arms next time the user reads.
    stopMic();
  }
}

function resetScrollToStart() {
  // Start the text just below the eye-line so the first line is where the
  // reader's eyes should land, not jammed at the very top.
  const startPad = el.scrollArea.clientHeight * eyeFraction();
  el.scrollInner.style.paddingTop = startPad + 'px';
  el.scrollInner.style.paddingBottom = el.scrollArea.clientHeight + 'px';
  state.offset = 0;
  applyOffset();  recomputeMaxOffset();
}

// ---- Auto-scroll (rAF) -------------------------------------------------
// The scroll loop is unchanged from v1 EXCEPT for one gate: when Voice mode
// is ON, the offset only advances while the mic reports speech. With Voice
// OFF, state.speaking is forced true, so this behaves byte-identically to v1.
let rafId = null;
let lastTs = 0;

function tick(ts) {
  if (!state.playing) return;
  if (!lastTs) lastTs = ts;
  const dt = (ts - lastTs) / 1000;
  lastTs = ts;

  // Voice gate: advance only while speaking. Off => speaking stays true.
  // We read state.offset fresh each frame, so a manual scroll that happened
  // between frames is already baked in — playback continues from the new spot.
  if (state.speaking) {
    state.offset += state.speed * dt;
  }

  // Stop when the whole script has scrolled past the eye-line.
  // (cached — reading scrollHeight every frame forces layout; review F4)
  const max = state.maxOffsetCache ?? maxOffset();
  if (state.offset >= max) {
    state.offset = max;
    applyOffset();
    setPlaying(false);
    return;
  }

  applyOffset();
  rafId = requestAnimationFrame(tick);
}

// Play/pause SVG icons (swapped in place of a text glyph so the button keeps
// its icon-family look). Pause = two bars; play = a triangle.
const ICON_PAUSE =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
const ICON_PLAY =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';

function setPlaying(on) {
  state.playing = on;
  el.playpause.innerHTML = on ? ICON_PAUSE : ICON_PLAY;
  el.playpause.classList.toggle('active', on);
  if (on) {
    lastTs = 0;
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(tick);
  } else {
    cancelAnimationFrame(rafId);
  }
}

function restart() {
  resetScrollToStart();
  if (state.playing) {
    lastTs = 0;
  }
}

// ---- Click-to-jump -----------------------------------------------------
// Reposition the scroll so the clicked word sits exactly on the eye-line.
// This is the recover-when-lost move — instant, no animation.
function jumpToWord(span) {
  if (!span) return;
  // Word center relative to the (untransformed) scroll-inner top. offsetTop
  // walks up the offsetParent chain (span -> p -> prompt-text -> scroll-inner
  // -> scroll-area); scroll-inner has no offset height contribution because
  // it's the positioned-ancestor's child, so measure against scroll-area.
  const areaRect = el.scrollArea.getBoundingClientRect();
  const spanRect = span.getBoundingClientRect();
  // Current top of the word inside the content = its viewport pos minus the
  // area's viewport pos, plus the current offset we've already scrolled.
  const wordTopInContent = spanRect.top - areaRect.top + state.offset;
  const wordCenter = wordTopInContent + spanRect.height / 2;
  const eyeY = el.scrollArea.clientHeight * eyeFraction();
  setOffset(wordCenter - eyeY);
}

// ---- Paragraph navigation ---------------------------------------------
// [ = previous paragraph start, ] = next. Lands each paragraph's first word
// on the eye-line. Works paused or playing.
function paragraphOffsets() {
  const areaRect = el.scrollArea.getBoundingClientRect();
  const eyeY = el.scrollArea.clientHeight * eyeFraction();
  const paras = el.promptText.querySelectorAll('p');
  const offsets = [];
  for (const p of paras) {
    const first = p.querySelector('.word');
    const ref = first || p;
    const r = ref.getBoundingClientRect();
    const topInContent = r.top - areaRect.top + state.offset;
    offsets.push(topInContent + r.height / 2 - eyeY);
  }
  return offsets;
}

function jumpParagraph(dir) {
  if (state.view !== 'prompt') return;
  const offsets = paragraphOffsets();
  if (!offsets.length) return;
  const EPS = 2;
  let target = null;
  if (dir < 0) {
    for (let i = offsets.length - 1; i >= 0; i--) {
      if (offsets[i] < state.offset - EPS) {
        target = offsets[i];
        break;
      }
    }
    if (target === null) target = offsets[0];
  } else {
    for (let i = 0; i < offsets.length; i++) {
      if (offsets[i] > state.offset + EPS) {
        target = offsets[i];
        break;
      }
    }
    if (target === null) target = offsets[offsets.length - 1];
  }
  setOffset(target);
}

// ---- Sound-activated scrolling (mic gate) ------------------------------
// getUserMedia -> AudioContext + AnalyserNode. We sample the time-domain
// buffer ~20x/sec, compute RMS, and compare to a threshold derived from the
// sensitivity slider. Above threshold => speaking (resume fast). Below for
// longer than SILENCE_HOLD_MS => paused (a slow-ish hold so it never fights
// the user between words). This is VOLUME gating only — no transcript, no
// recognition, all local math.
const SILENCE_HOLD_MS = 350; // silence must persist this long before pausing
const SAMPLE_INTERVAL_MS = 50; // ~20 checks/sec

let audioCtx = null;
let micStream = null;
let analyser = null;
let sampleTimer = null;
let sampleBuf = null;
let lastSpeechTs = 0;
let smoothedLevel = 0; // EMA of RMS for a calm meter

function sensitivityToThreshold() {
  // Slider 1..100. Higher sensitivity => lower RMS threshold (triggers on
  // quieter speech). RMS of normalized audio is small, so map into a
  // conservative low band: ~0.003 (very sensitive) .. ~0.06 (needs volume).
  const s = Math.max(1, Math.min(100, state.micSensitivity));
  return 0.06 - (s / 100) * 0.057;
}

async function startMic() {
  clearVoiceMsg();
  if (audioCtx) return true; // already running
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showVoiceMsg('Mic not available on this system.');
    return false;
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    // Permission denied / no device: revert the toggle, tell the user, and
    // never break the app — reading still works without the mic.
    console.warn('[teleprompter] mic access failed:', err && err.name);
    showVoiceMsg('Mic access denied — Voice off. Reading still works.');
    return false;
  }

  const Ctx = window.AudioContext || window.webkitAudioContext;
  audioCtx = new Ctx();
  const src = audioCtx.createMediaStreamSource(micStream);
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  sampleBuf = new Float32Array(analyser.fftSize);
  src.connect(analyser);

  lastSpeechTs = performance.now();
  smoothedLevel = 0;
  sampleTimer = setInterval(sampleMic, SAMPLE_INTERVAL_MS);
  el.micMeter.classList.remove('hidden');
  return true;
}

function sampleMic() {
  if (!analyser) return;
  analyser.getFloatTimeDomainData(sampleBuf);
  let sum = 0;
  for (let i = 0; i < sampleBuf.length; i++) {
    const v = sampleBuf[i];
    sum += v * v;
  }
  const rms = Math.sqrt(sum / sampleBuf.length);

  // Smooth for the meter so it reads calm, not jittery.
  smoothedLevel = smoothedLevel * 0.6 + rms * 0.4;
  const threshold = sensitivityToThreshold();

  const now = performance.now();
  const loud = rms >= threshold;
  if (loud) lastSpeechTs = now;
  // Resume fast on voice; pause only after silence has held long enough.
  const speaking = now - lastSpeechTs < SILENCE_HOLD_MS;
  state.speaking = speaking;

  // Meter: fill scaled so the threshold sits around the middle of the bar.
  const pct = Math.min(100, (smoothedLevel / (threshold * 2)) * 100);
  el.micMeterFill.style.width = pct.toFixed(1) + '%';
  el.micMeter.classList.toggle('speaking', speaking);
}

function stopMic() {
  if (sampleTimer) {
    clearInterval(sampleTimer);
    sampleTimer = null;
  }
  if (micStream) {
    for (const track of micStream.getTracks()) track.stop();
    micStream = null;
  }
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
  analyser = null;
  sampleBuf = null;
  el.micMeter.classList.add('hidden');
  el.micMeter.classList.remove('speaking');
  el.micMeterFill.style.width = '0%';
  // With the gate down, the scroll must never be stuck "silent".
  state.speaking = true;
}

async function setVoice(on) {
  if (on) {
    const ok = await startMic();
    if (!ok) {
      // Startup failed: keep Voice OFF (byte-identical v1 fallback).
      state.voiceOn = false;
      state.speaking = true;
      applyVoiceUi();
      persist();
      return;
    }
    state.voiceOn = true;
    // Gate starts closed; the first detected speech opens it.
    state.speaking = false;
  } else {
    state.voiceOn = false;
    stopMic();
    state.speaking = true; // ungated => always advancing
  }
  applyVoiceUi();
  persist();
}

function applyVoiceUi() {
  el.voiceToggle.classList.toggle('active', state.voiceOn);
  el.voiceToggle.textContent = state.voiceOn ? 'Voice ✓' : 'Voice';
  el.micMeter.classList.toggle('hidden', !state.voiceOn);
}

function showVoiceMsg(msg) {
  el.voiceMsg.textContent = msg;
  el.voiceMsg.classList.remove('hidden');
  clearTimeout(showVoiceMsg._t);
  showVoiceMsg._t = setTimeout(clearVoiceMsg, 4000);
}
function clearVoiceMsg() {
  el.voiceMsg.classList.add('hidden');
  el.voiceMsg.textContent = '';
}

// ---- Script history ----------------------------------------------------
// Keep the last 10 DISTINCT scripts. Snapshot happens on Edit->Prompt (a
// meaningful change point), not per keystroke. Dedupe: if the incoming text
// equals the newest entry (trimmed), we skip; if it matches an older entry,
// that entry moves to the top instead of duplicating.
function snapshotHistory(rawText) {
  const text = (rawText || '').trim();
  if (!text) return;
  const existingIdx = state.history.findIndex((h) => h.text.trim() === text);
  if (existingIdx === 0) return; // already newest — nothing to do
  if (existingIdx > 0) state.history.splice(existingIdx, 1); // pull dup up
  state.history.unshift({ text: rawText, ts: Date.now() });
  if (state.history.length > 10) state.history.length = 10;
  renderHistory();
  persist();
}

function renderHistory() {
  const list = state.history;
  el.historyPanel.classList.toggle('hidden', list.length === 0);
  const rows = [];
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    const snippet = entry.text
      .trim()
      .split(/\s+/)
      .slice(0, 8)
      .join(' ');
    rows.push(
      '<li data-idx="' +
        i +
        '"><span class="hist-snippet">' +
        escapeHtml(snippet || '(empty)') +
        '</span><span class="hist-time">' +
        formatTime(entry.ts) +
        '</span></li>'
    );
  }
  el.historyList.innerHTML = rows.join('');
}

function formatTime(ts) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return time;
  const date = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return date + ' ' + time;
}

function loadHistory(idx) {
  const entry = state.history[idx];
  if (!entry) return;
  el.scriptInput.value = entry.text;
  state.script = entry.text;
  persist();
}

// ---- Adjusters ---------------------------------------------------------
// Paint the purple fill-side of a styled range input by writing the filled
// fraction (0..100%) into a CSS var the track gradient reads. Pure cosmetics.
function paintRangeFill(input) {
  const min = Number(input.min) || 0;
  const max = Number(input.max) || 100;
  const val = Number(input.value);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--fill', pct.toFixed(1) + '%');
}
function paintAllRangeFills() {
  updateSliderReadouts();
  paintRangeFill(el.speedSlider);
  paintRangeFill(el.sizeSlider);
  paintRangeFill(el.sensSlider);
  paintRangeFill(el.eyelineSlider);
}

function updateSliderReadouts() {
  const pct = (v, lo, hi) => Math.round(((v - lo) / (hi - lo)) * 100) + '%';
  const set = (id, text) => { const n = document.getElementById(id); if (n) n.textContent = text; };
  set('speed-val', pct(state.speed, 10, 200));
  set('size-val', state.fontSize + 'px');
  set('sens-val', state.micSensitivity + '%');
  set('eyeline-val', state.eyeLine + '%');
}

function setSpeed(v) {
  state.speed = Math.max(10, Math.min(200, Math.round(v)));
  el.speedSlider.value = state.speed;
  paintRangeFill(el.speedSlider);
  updateSliderReadouts();
  persist();
}

function setFontSize(v) {
  state.fontSize = Math.max(20, Math.min(90, Math.round(v)));
  el.sizeSlider.value = state.fontSize;
  paintRangeFill(el.sizeSlider);
  applyFontSize();
  updateSliderReadouts();
  persist();
}

function setSensitivity(v) {
  state.micSensitivity = Math.max(1, Math.min(100, Math.round(v)));
  el.sensSlider.value = state.micSensitivity;
  paintRangeFill(el.sensSlider);
  updateSliderReadouts();
  persist();
}

function setEyeLine(v) {
  state.eyeLine = Math.max(15, Math.min(50, Math.round(v)));
  el.eyelineSlider.value = state.eyeLine;
  paintRangeFill(el.eyelineSlider);
  applyEyeLine();
  // Re-seat the start padding so the guide and the text stay aligned.
  if (state.view === 'prompt') {
    const startPad = el.scrollArea.clientHeight * eyeFraction();
    el.scrollInner.style.paddingTop = startPad + 'px';
    applyOffset();
  }
  recomputeMaxOffset();
  updateSliderReadouts();
  persist();
}

// ---- Wiring ------------------------------------------------------------
el.viewToggle.addEventListener('click', () =>
  setView(state.view === 'prompt' ? 'edit' : 'prompt')
);
el.mirrorToggle.addEventListener('click', () => {
  state.mirror = !state.mirror;
  applyMirror();
  persist();
});
el.voiceToggle.addEventListener('click', () => setVoice(!state.voiceOn));

function applyPinnedUi() {
  el.pinToggle.classList.toggle('active', state.pinned);
  el.pinToggle.textContent = state.pinned ? '\ud83d\udccc Pinned' : '\ud83d\udccc Pin';
  el.pinToggle.title = state.pinned
    ? 'Pinned: floating over everything (recording mode) — click or P to unpin'
    : 'Unpinned: normal window, goes behind other apps — click or P to pin for recording';
}

function setPinned(v) {
  state.pinned = !!v;
  window.teleprompter.setPinned(state.pinned);
  applyPinnedUi();
  persist();
}

el.pinToggle.addEventListener('click', () => setPinned(!state.pinned));
el.closeBtn.addEventListener('click', () => window.teleprompter.hide());

el.scriptInput.addEventListener('input', () => {
  state.script = el.scriptInput.value;
  persist();
});

el.playpause.addEventListener('click', () => setPlaying(!state.playing));
el.restart.addEventListener('click', restart);
el.speedSlider.addEventListener('input', (e) => setSpeed(Number(e.target.value)));
el.sizeSlider.addEventListener('input', (e) => setFontSize(Number(e.target.value)));
el.sensSlider.addEventListener('input', (e) => setSensitivity(Number(e.target.value)));
el.eyelineSlider.addEventListener('input', (e) => setEyeLine(Number(e.target.value)));
el.markersToggle.addEventListener('click', () => {
  state.pauseMarkers = !state.pauseMarkers;
  applyPauseMarkers();
  persist();
});

function applyEyeLineVisible() {
  document.getElementById('eyeline').classList.toggle('hidden', !state.eyeLineOn);
  document.getElementById('line-toggle').classList.toggle('active', state.eyeLineOn);
}

document.getElementById('line-toggle').addEventListener('click', () => {
  state.eyeLineOn = !state.eyeLineOn;
  applyEyeLineVisible();
  persist();
});

// Click-to-jump: ONE delegated listener on the word container (not per span).
el.promptText.addEventListener('click', (e) => {
  const span = e.target.closest('.word');
  if (span) jumpToWord(span);
});

// Manual scroll: trackpad / wheel scrubs the reading position. The area is
// overflow:hidden and moved by transform, so there's no native scroll to
// fight — we translate the wheel delta straight into the offset source of
// truth via setOffset(). Because the rAF loop reads state.offset fresh every
// frame, this works paused OR playing: scroll back to a spot, hit play, and
// it continues from there with no jump-back. Scrolling while playing just
// absorbs the delta and keeps rolling. passive:false so we can preventDefault
// (this is a scrub gesture, not page scroll). Only active in prompt view.
el.scrollArea.addEventListener(
  'wheel',
  (e) => {
    if (state.view !== 'prompt') return;
    e.preventDefault();
    // deltaY > 0 = scroll down = advance the script (offset increases).
    setOffset(state.offset + e.deltaY);
  },
  { passive: false }
);

// History: delegated click to load; clear-all button.
el.historyList.addEventListener('click', (e) => {
  const li = e.target.closest('li[data-idx]');
  if (li) loadHistory(Number(li.dataset.idx));
});
el.historyClear.addEventListener('click', () => {
  state.history = [];
  renderHistory();
  persist();
});

// ---- Keyboard shortcuts ------------------------------------------------
document.addEventListener('keydown', (e) => {
  const typing =
    document.activeElement === el.scriptInput && state.view === 'edit';

  // Cmd +/- for font size works anywhere (prompt view is where it matters).
  if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) {
    e.preventDefault();
    setFontSize(state.fontSize + 2);
    return;
  }
  if ((e.metaKey || e.ctrlKey) && (e.key === '-' || e.key === '_')) {
    e.preventDefault();
    setFontSize(state.fontSize - 2);
    return;
  }

  // While typing in the editor, don't hijack letter keys.
  if (typing) return;

  switch (e.key) {
    case 'e':
    case 'E':
      e.preventDefault();
      setView(state.view === 'prompt' ? 'edit' : 'prompt');
      break;
    case 'm':
    case 'M':
      e.preventDefault();
      state.mirror = !state.mirror;
      applyMirror();
      persist();
      break;
    case 'p':
      setPinned(!state.pinned);
      break;
    case 'v':
    case 'V':
      e.preventDefault();
      setVoice(!state.voiceOn);
      break;
    case ' ':
      if (state.view === 'prompt') {
        e.preventDefault();
        setPlaying(!state.playing);
      }
      break;
    case 'r':
    case 'R':
      if (state.view === 'prompt') {
        e.preventDefault();
        restart();
      }
      break;
    case '[':
      if (state.view === 'prompt') {
        e.preventDefault();
        jumpParagraph(-1);
      }
      break;
    case ']':
      if (state.view === 'prompt') {
        e.preventDefault();
        jumpParagraph(1);
      }
      break;
    case 'ArrowUp':
      if (state.view === 'prompt') {
        e.preventDefault();
        setSpeed(state.speed + 5);
      }
      break;
    case 'ArrowDown':
      if (state.view === 'prompt') {
        e.preventDefault();
        setSpeed(state.speed - 5);
      }
      break;
  }
});

// ---- Boot --------------------------------------------------------------
async function boot() {
  const saved = await window.teleprompter.getSettings();
  state.script = saved.script || '';
  state.speed = saved.speed ?? 60;
  state.fontSize = saved.fontSize ?? 44;
  state.mirror = !!saved.mirror;
  state.micSensitivity = saved.micSensitivity ?? 30;
  state.pauseMarkers = !!saved.pauseMarkers;
  state.eyeLine = saved.eyeLine ?? 25;
  state.eyeLineOn = saved.eyeLineOn !== false;
  state.pinned = saved.pinned !== false;
  applyPinnedUi();
  state.history = Array.isArray(saved.history) ? saved.history : [];
  // Voice never auto-starts on boot (it needs an explicit, permission-
  // gated user gesture); the mic gate is off until toggled, so scrolling is
  // ungated (state.speaking stays true) exactly like v1.
  state.voiceOn = false;
  state.speaking = true;

  el.scriptInput.value = state.script;
  el.speedSlider.value = state.speed;
  el.sizeSlider.value = state.fontSize;
  el.sensSlider.value = state.micSensitivity;
  applyFontSize();
  applyMirror();
  applyPauseMarkers();
  applyEyeLine();
  applyVoiceUi();
  paintAllRangeFills();
  renderHistory();

  setView('edit');
}

// ---- Self-test hook ----------------------------------------------------
// Main asks us to load a demo script and start reading in PROMPT view so the
// captured screenshot shows the real reading experience — now with word-span
// rendering and pause markers ON so the orchestrator can see both.
const DEMO_SCRIPT = [
  "Hey — welcome back to the channel. If you're new here, I break down how to",
  "actually build with AI, not just talk about it.",
  "",
  "Today we're doing something different. I'm going to show you the exact",
  "workflow I use to ship a real product in a single weekend.",
  "",
  "No fluff, no theory — just the build. Let's get into it!",
].join('\n');

window.teleprompter.onSelfTest(() => {
  el.scriptInput.value = DEMO_SCRIPT;
  state.script = DEMO_SCRIPT;
  state.fontSize = 46;
  el.sizeSlider.value = 46;
  applyFontSize();
  // Turn pause markers ON so the screenshot shows the breath-dot cues on the
  // sentence-ending words (the word-span rendering is visible either way).
  state.pauseMarkers = true;
  applyPauseMarkers();
  setView('prompt');
  setPlaying(true);
  // Exercise the real persistence path so a headless run proves settings
  // write to disk (the debounced user path wouldn't fire before quit).
  window.teleprompter.saveSettings({
    script: DEMO_SCRIPT,
    speed: state.speed,
    fontSize: state.fontSize,
    mirror: state.mirror,
    voiceOn: state.voiceOn,
    micSensitivity: state.micSensitivity,
    pauseMarkers: state.pauseMarkers,
    eyeLine: state.eyeLine,
    eyeLineOn: state.eyeLineOn,
    pinned: state.pinned,
    history: state.history,
  });
});

// Second selftest step: seed a recent-scripts entry and flip to EDIT view so
// the orchestrator can screenshot the edit-view polish with the history panel
// populated. Selftest-only; the normal snapshot path is untouched.
window.teleprompter.onSelfTestEdit(() => {
  state.history = [
    { text: DEMO_SCRIPT, ts: Date.now() - 1000 * 60 * 8 },
    {
      text:
        'Quick reminder for tomorrow: batch the three short clips first, then '
        + 'record the long-form walkthrough while the light is still good.',
      ts: Date.now() - 1000 * 60 * 60 * 26,
    },
  ];
  renderHistory();
  setView('edit');
});

boot();
