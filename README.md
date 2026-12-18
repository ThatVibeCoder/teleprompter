# Teleprompter

A small always-on-top floating teleprompter for macOS. It is a slim, frameless,
semi-transparent dark panel that docks at the top-center of your screen (right
under the webcam) and floats above other windows, including fullscreen apps, so
you can read a script while looking straight at the lens.

Think of it as a desktop widget you pull down when recording and summon or hide
with a global hotkey. It is not a normal window and not fullscreen.

## Features

- Floating, frameless, transparent panel that can stay above fullscreen apps
- Edit view for your script and Prompt view for reading it
- Auto-scroll with adjustable speed, font size and eye-line position
- Mirror mode (flips the reading text only), for glass or beam-splitter rigs
- Voice mode: scrolls only while you are speaking (volume gating, see below)
- Click any word to jump it onto the eye-line; jump paragraph to paragraph
- Optional pause markers (a dot after sentence endings) as breath cues
- Pin / unpin: float over everything, or behave like a normal window
- Recent scripts list (last 10)
- Script, settings and window position are saved between launches

## Requirements

- macOS (the window behavior is tuned for macOS Spaces and fullscreen apps)
- [Node.js](https://nodejs.org) and npm
- A microphone, only if you want to use Voice mode

Electron is installed for you by `npm install`.

## Install and run

```bash
git clone https://github.com/ThatVibeCoder/teleprompter.git
cd teleprompter
npm install        # one time, installs Electron
npm start          # launch the teleprompter (npm run dev does the same)
```

Quit with **Cmd+Q**. The **✕** button only hides the panel so you can bring it
back instantly with the global hotkey. It does not quit.

### Build a standalone app (optional)

```bash
npm run package
```

This uses `@electron/packager` to produce an Apple Silicon (arm64) app in
`dist/Teleprompter-darwin-arm64/Teleprompter.app`. The app is not code-signed
or notarized, so macOS may warn the first time you open it.

## Shortcuts

| Key | Where | Action |
|---|---|---|
| **Cmd+Shift+T** | anywhere (global) | Show / hide the panel |
| **E** | in the app | Toggle Edit and Prompt view |
| **M** | in the app | Mirror mode |
| **V** | in the app | Toggle Voice mode (sound-activated scroll) |
| **P** | in the app | Pin / unpin (float over everything or normal window) |
| **Space** | Prompt view | Play / pause auto-scroll |
| **R** | Prompt view | Restart from the top |
| **[** / **]** | Prompt view | Jump to previous / next paragraph |
| **Up / Down** | Prompt view | Speed up / slow down |
| **Cmd +** / **Cmd -** | in the app | Font size up / down |
| **Cmd+Q** | anywhere | Quit |

Letter shortcuts are ignored while you are typing in the script editor.
Clicking a word in Prompt view jumps it onto the eye-line.

On-screen controls cover the same actions: Edit, Mirror, Voice, Pin and hide
buttons in the top strip, and in Prompt view play/pause, restart, and sliders
for Speed, Size, Mic sensitivity and Eye-line position, plus a Marks toggle.

## Voice mode

Toggle with **V** or the **Voice** button. When on, the scroll advances only
while you are speaking. The app opens the microphone, measures the volume about
20 times a second, and scrolls while the level is above a threshold. After
about 350 ms of silence it pauses. A thin bar across the top of the reading
area shows the mic level, and the **Mic** slider sets sensitivity.

- This is volume gating, not speech recognition. There is no transcript, and
  nothing leaves your machine.
- macOS asks for microphone permission the first time you turn Voice on. If you
  deny it, or there is no mic, Voice goes back to off with a short message, and
  reading keeps working.

## What is saved

Script text, speed, font size, mirror, pin state, Voice on/off, mic
sensitivity, pause markers, eye-line position, window position and size, and
the last 10 scripts are saved to:

```
~/Library/Application Support/teleprompter/settings.json
```

They are restored on the next launch.

## Self-test

```bash
npm start -- --selftest      # or: SELFTEST=1 npm start
```

Launches with a demo script, scrolls in Prompt view with pause markers on,
writes `/tmp/teleprompter-selftest.png` and `/tmp/teleprompter-selftest.json`
(window bounds, always-on-top state, visibility), then quits. It is a quick way
to confirm the window renders on a machine without watching it.

## Project layout

```
package.json         # scripts and Electron devDependency
main.js              # window, global hotkey, IPC, JSON persistence
preload.js           # context-isolated bridge to the renderer
renderer/index.html  # Edit and Prompt view markup
renderer/style.css   # widget styling, eye-line, controls
renderer/app.js      # views, auto-scroll, shortcuts, word click-to-jump,
                     #   mic gate, history, pause markers
```

## How it behaves

- **Floats over fullscreen:** uses `setAlwaysOnTop(true, 'screen-saver')` and
  `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`, so it
  survives Space switches and fullscreen Spaces while pinned.
- **Summoning does not steal focus:** showing the panel with the hotkey uses
  `showInactive()`, so your recording app keeps keyboard focus. Click into the
  panel when you want to type.
- **Dragging and resizing:** drag the top strip to move it; drag an edge to
  resize. Controls and the editor are not drag handles.
- **Eye-line:** a subtle guide sits at an adjustable position (default 25% from
  the top, 15 to 50% via the **Eye** slider). The script starts just below it.

## Manual checks

Things worth confirming by hand on your own machine:

1. Press **Cmd+Shift+T** with another app focused. The panel appears at
   top-center. Press again and it hides.
2. Put a video or recording app in fullscreen and summon the panel. It should
   float on top while pinned.
3. Summon the panel, click into the editor and type. Click back to your app.
4. Drag and resize the panel, quit, relaunch. Position and size are restored.
5. Paste a script, press **E**, then **Space**. It scrolls smoothly; **Up/Down**
   change speed, **Cmd +/-** change size, **R** restarts, **M** mirrors.
6. Press **V**, allow the mic, and read aloud. Scrolling follows your voice.
   Deny the mic once to confirm Voice falls back to off and reading still works.
7. Click a word further down, then use **[** and **]**. Both jump instantly.
