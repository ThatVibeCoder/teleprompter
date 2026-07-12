# Teleprompter

Brian's personal always-on-top floating teleprompter. A slim, frameless,
semi-transparent dark panel that docks at the **top-center** of the screen
(right under the webcam) and floats above **everything** — including
fullscreen apps — so you can read a script straight down the lens.

Mental model: a desktop widget you pull down when recording, summon/hide with a
global hotkey. Not a normal window, not fullscreen.

## Run

```bash
npm install        # one time — installs Electron as a devDependency
npm run dev        # launch the teleprompter
npm start          # same thing
```

Quit with **Cmd+Q** or the dock. The **✕** button only *hides* the panel
(so you can re-summon it instantly) — it does not quit.

### Self-test (headless verification)

```bash
npm run dev -- --selftest      # or:  SELFTEST=1 npm run dev
```

Launches, loads a demo script, starts scrolling in PROMPT view **with
pause-markers ON** (so the capture shows the word-span rendering + breath
dots), waits ~2.5s, then writes:

- `/tmp/teleprompter-selftest.png` — screenshot of the real reading experience
- `/tmp/teleprompter-selftest.json` — `{ bounds, alwaysOnTop, visible, level }`

…and quits. This is how a headless/automated run confirms the GUI renders.

## Shortcuts

| Key | Where | Action |
|---|---|---|
| **Cmd+Shift+T** | anywhere (global) | Show / hide the panel (hide = `win.hide()`, instant re-summon) |
| **E** | anywhere in-app | Toggle Edit ↔ Prompt view |
| **M** | anywhere in-app | Mirror mode (flips the reading text only) |
| **V** | anywhere in-app | Toggle **Voice** mode (sound-activated scroll) |
| **Space** | Prompt view | Play / pause auto-scroll |
| **R** | Prompt view | Restart to top |
| **[** / **]** | Prompt view | Jump to previous / next paragraph start |
| **click a word** | Prompt view | Jump that word onto the eye-line (recover-when-lost) |
| **↑ / ↓** | Prompt view | Speed up / slow down scroll |
| **Cmd + / Cmd −** | anywhere in-app | Font size up / down |
| **Cmd+Q** | anywhere | Quit the app |

On-screen controls mirror all of the above: the grip strip has
Edit/Mirror/**Voice**/✕; Prompt view has play/pause, restart, and
Speed + Size + **Mic** (sensitivity) + **Eye** (eye-line position) sliders,
plus a **Marks** (pause-markers) toggle. The EDIT view carries a compact
**Recent Scripts** history list.

### Voice mode (sound-activated scrolling)

Toggle with **V** or the **Voice** button. When ON, the auto-scroll only
advances **while you're actually speaking** — the app opens the mic
(`getUserMedia` → `AudioContext` + `AnalyserNode`), measures the RMS level
~20×/sec, and gates the scroll: sound above the threshold resumes it, silence
longer than ~350 ms pauses it. A thin **mic-level bar** across the top of the
reading area shows it's hearing you (it turns teal while it counts you as
speaking), and the **Mic** slider tunes sensitivity (lower threshold = triggers
on quieter speech). Both are persisted.

- **This is volume gating, not speech recognition** — no transcript, nothing
  leaves the machine, all local math.
- **First run prompts for mic access (macOS):** the OS asks to allow the
  microphone the first time you turn Voice on. If you **deny** (or there's no
  mic), Voice reverts to OFF, a small inline message says so, and reading keeps
  working normally.
- **Voice OFF = v1 behavior, exactly.** With the gate down the scroll is
  ungated and the app behaves byte-identically to v1.

## What persists

Script text, speed, font size, mirror state, window position/size, and the
v1.1 settings — Voice on/off, mic sensitivity, pause-markers on/off, eye-line
position, and the last 10 scripts (history) — are saved (debounced) to:

```
~/Library/Application Support/teleprompter/settings.json
```

…and restored on next launch.

## Behavior notes / design decisions

- **Floats over fullscreen:** the window uses
  `setAlwaysOnTop(true, 'screen-saver')` (plain `alwaysOnTop` loses to
  fullscreen video apps) plus
  `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })` so it
  survives Space switches and fullscreen Spaces.
- **Transparent widget:** the window is frameless + transparent with no
  shadow. Only the inner rounded `#panel` div paints — that's what stops the
  whole window rendering as a black rectangle.
- **Summon doesn't steal focus:** the Cmd+Shift+T *show* path uses
  `win.showInactive()`, so summoning the prompter does **not** rip keyboard
  focus away from the app you're recording in (e.g. a screen recorder). You
  can still click into the EDIT textarea and type normally — clicking the
  window gives it focus on demand; it just doesn't *grab* focus on summon.
- **Dragging:** only the top grip strip is draggable
  (`-webkit-app-region: drag`); every button, slider, and the textarea is
  `no-drag` so they stay clickable.
- **Resizing:** frameless macOS windows still resize from the edges
  (`resizable: true`); a 4px inset around the panel keeps those edges grabbable.
- **Eye-line:** a subtle teal guide sits at an adjustable position (default
  25% from top, tunable 15–50% via the **Eye** slider, persisted); the script
  starts just below it so your first line lands where your eyes should be. Both
  the scroll math and click-to-jump respect the current eye-line.
- **Click-to-jump & paragraph keys are the recovery moves:** when you fall
  behind, click any word to snap it onto the eye-line, or use **[** / **]** to
  jump paragraph-to-paragraph — instant, no animation, works paused or playing.
  The script renders as individual word `<span>`s (one delegated click handler
  on the container, not per-span listeners, so long scripts stay fast).
- **Pause markers:** the **Marks** toggle adds a subtle dot after
  sentence-ending words (`. ! ? …`) as breath cues. Off by default, persisted.

## Test checklist (for Brian)

Things only a human at the machine can confirm:

1. **Global summon:** press **Cmd+Shift+T** with another app focused — panel
   appears at top-center; press again — it hides instantly.
2. **Over fullscreen:** put a video app (or QuickTime/Screen recording) in
   **fullscreen**, then Cmd+Shift+T — the panel should still float on top.
3. **Focus:** with your recording app focused, summon the panel, then click
   into the EDIT textarea — confirm you can type; then click back to your app
   and confirm it didn't lose its place.
4. **Drag:** grab the top "TELEPROMPTER" strip and drag the panel — it moves;
   the position sticks after a restart.
5. **Resize:** drag a window edge to make it taller/wider — size sticks after
   restart.
6. **Read test:** paste a real script, press **E**, hit **Space** — text
   scrolls smoothly at a readable size from ~3 feet; **↑/↓** tune speed,
   **Cmd +/−** tune size, **R** restarts, **M** mirrors (for a glass/beam-
   splitter rig).
7. **Persistence:** set a speed/size/script, quit with **Cmd+Q**, relaunch —
   everything comes back (now also Voice on/off, mic sensitivity, markers,
   eye-line, and the history list).
8. **Voice mode:** press **V** — macOS prompts for mic access the first time;
   allow it, then read out loud — the scroll should advance while you talk and
   pause when you go quiet (the top mic-bar turns teal while it hears you).
   Tune the **Mic** slider if it's too eager or too sluggish. Then press **V**
   to turn it off and confirm scrolling is ungated again.
9. **Mic denied:** deny the mic prompt (or run with no mic) — Voice should
   revert to OFF with a small inline message, and reading must still work.
10. **Click-to-jump:** while reading, click a word further down — it should
    snap onto the eye-line instantly. Then use **[** / **]** to hop paragraphs.

## Structure

```
package.json        # scripts + electron devDependency
main.js             # window, global hotkey, IPC, JSON persistence
preload.js          # contextIsolated bridge (getSettings/saveSettings/hide)
renderer/index.html # the two views (edit + prompt) markup
renderer/style.css  # transparent-widget styling, eye-line, controls
renderer/app.js      # view switching, rAF auto-scroll, shortcuts, persistence,
                     #   word-spans + click-to-jump, mic gate, history, markers
```

## Distribution (parked — Brian's call when v1 is proven)
Voice-FOLLOW (speech-recognition word tracking) is a parked v2 idea — Electron's SpeechRecognition backend is unreliable/absent; the likely path is a tiny native Swift SFSpeechRecognizer helper process or whisper.cpp; decide when we get there.

The path to "people can download this" (both ideas are one project):
1. Push this repo to GitHub (public) — `ThatVibeCoder/teleprompter`.
2. `npm run package` → zip `dist/Teleprompter-darwin-arm64/Teleprompter.app` → attach to a GitHub Release.
3. Create a Homebrew tap repo (`ThatVibeCoder/homebrew-tap`) with a cask pointing at the release zip → `brew install --cask thatvibecoder/tap/teleprompter`.
4. For strangers' Macs to install without Gatekeeper warnings: Apple Developer signing + notarization ($99/yr). Skippable for personal/community use with a one-line `xattr` workaround documented in the release notes.
Not doing any of this until the app has proven itself in real recording sessions.
