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
};

// ---- Elements ----------------------------------------------------------
const el = {
  panel: document.getElementById('panel'),
  viewToggle: document.getElementById('view-toggle'),
  mirrorToggle: document.getElementById('mirror-toggle'),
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
};

// ---- Persistence (debounced) ------------------------------------------
let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    window.teleprompter.saveSettings({
      script: state.script,
      speed: state.speed,
      fontSize: state.fontSize,
      mirror: state.mirror,
    });
  }, 400);
}

// ---- Rendering ---------------------------------------------------------
function renderScriptToPrompt() {
  // Split on blank lines into paragraphs so line-height + spacing read well.
  const text = state.script || '';
  const paras = text.split(/\n{2,}/);
  el.promptText.innerHTML = '';
  for (const p of paras) {
    const node = document.createElement('p');
    // Preserve single newlines within a paragraph as <br>.
    node.innerHTML = p
      .split('\n')
      .map((line) => escapeHtml(line))
      .join('<br>');
    el.promptText.appendChild(node);
  }
}

function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function applyFontSize() {
  el.promptText.style.fontSize = state.fontSize + 'px';
}

function applyMirror() {
  el.scrollInner.classList.toggle('mirror', state.mirror);
  el.mirrorToggle.textContent = state.mirror ? 'Mirror ✓' : 'Mirror';
}

function applyOffset() {
  el.scrollInner.style.transform = `translateY(${-state.offset}px)`;
}

// ---- View switching ----------------------------------------------------
function setView(view) {
  state.view = view;
  const prompt = view === 'prompt';
  el.editView.classList.toggle('hidden', prompt);
  el.promptView.classList.toggle('hidden', !prompt);
  el.viewToggle.textContent = prompt ? '◀ Edit' : 'Prompt ▶';

  if (prompt) {
    // Push latest script into the prompter and start reading from where the
    // text begins comfortably below the eye-line.
    state.script = el.scriptInput.value;
    renderScriptToPrompt();
    resetScrollToStart();
  } else {
    setPlaying(false);
  }
}

function resetScrollToStart() {
  // Start the text just below the eye-line so the first line is where the
  // reader's eyes should land, not jammed at the very top.
  const startPad = el.scrollArea.clientHeight * 0.25;
  el.scrollInner.style.paddingTop = startPad + 'px';
  el.scrollInner.style.paddingBottom = el.scrollArea.clientHeight + 'px';
  state.offset = 0;
  applyOffset();
}

// ---- Auto-scroll (rAF) -------------------------------------------------
let rafId = null;
let lastTs = 0;

function tick(ts) {
  if (!state.playing) return;
  if (!lastTs) lastTs = ts;
  const dt = (ts - lastTs) / 1000;
  lastTs = ts;

  state.offset += state.speed * dt;

  // Stop when the whole script has scrolled past the eye-line.
  const maxOffset = el.scrollInner.scrollHeight - el.scrollArea.clientHeight * 0.25;
  if (state.offset >= maxOffset) {
    state.offset = maxOffset;
    applyOffset();
    setPlaying(false);
    return;
  }

  applyOffset();
  rafId = requestAnimationFrame(tick);
}

function setPlaying(on) {
  state.playing = on;
  el.playpause.textContent = on ? '❚❚' : '▶';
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

// ---- Adjusters ---------------------------------------------------------
function setSpeed(v) {
  state.speed = Math.max(10, Math.min(200, Math.round(v)));
  el.speedSlider.value = state.speed;
  persist();
}

function setFontSize(v) {
  state.fontSize = Math.max(20, Math.min(90, Math.round(v)));
  el.sizeSlider.value = state.fontSize;
  applyFontSize();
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
el.closeBtn.addEventListener('click', () => window.teleprompter.hide());

el.scriptInput.addEventListener('input', () => {
  state.script = el.scriptInput.value;
  persist();
});

el.playpause.addEventListener('click', () => setPlaying(!state.playing));
el.restart.addEventListener('click', restart);
el.speedSlider.addEventListener('input', (e) => setSpeed(Number(e.target.value)));
el.sizeSlider.addEventListener('input', (e) => setFontSize(Number(e.target.value)));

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

  el.scriptInput.value = state.script;
  el.speedSlider.value = state.speed;
  el.sizeSlider.value = state.fontSize;
  applyFontSize();
  applyMirror();

  setView('edit');
}

// ---- Self-test hook ----------------------------------------------------
// Main asks us to load a demo script and start reading in PROMPT view so the
// captured screenshot shows the real reading experience.
const DEMO_SCRIPT = [
  "Hey — welcome back to the channel. If you're new here, I break down how to",
  "actually build with AI, not just talk about it.",
  "",
  "Today we're doing something different. I'm going to show you the exact",
  "workflow I use to ship a real product in a single weekend.",
  "",
  "No fluff, no theory — just the build. Let's get into it.",
].join('\n');

window.teleprompter.onSelfTest(() => {
  el.scriptInput.value = DEMO_SCRIPT;
  state.script = DEMO_SCRIPT;
  state.fontSize = 46;
  el.sizeSlider.value = 46;
  applyFontSize();
  setView('prompt');
  setPlaying(true);
  // Exercise the real persistence path so a headless run proves settings
  // write to disk (the debounced user path wouldn't fire before quit).
  window.teleprompter.saveSettings({
    script: DEMO_SCRIPT,
    speed: state.speed,
    fontSize: state.fontSize,
    mirror: state.mirror,
  });
});

boot();
