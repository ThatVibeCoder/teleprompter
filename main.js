'use strict';

const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  screen,
  session,
  Tray,
  Menu,
  nativeImage,
} = require('electron');
const path = require('path');
const fs = require('fs');

// ---- Flags -------------------------------------------------------------
const SELFTEST =
  process.argv.includes('--selftest') || process.env.SELFTEST === '1';

// ---- Persistence -------------------------------------------------------
// Settings live in a JSON file under the OS userData dir so they survive
// restarts. We read it once on launch and write it (debounced by the
// renderer) whenever anything changes.
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');

const DEFAULT_SETTINGS = {
  script: '',
  speed: 60, // px/sec-ish scroll rate; renderer owns the exact mapping
  fontSize: 44, // px
  mirror: false,
  bounds: null, // { x, y, width, height } once the user moves/resizes
  // ---- v1.1 additions ----
  voiceOn: false, // sound-activated scroll (mic gate); default OFF = v1 behavior
  micSensitivity: 30, // 1..100 slider; maps to an RMS speak/silence threshold
  pauseMarkers: false, // sentence-end breath dots; off by default
  eyeLineOn: true, // eye-line guide shown by default (Line toggle)
  pinned: true, // 📌 always-on-top overlay mode; false = behaves like a normal window
  eyeLine: 25, // eye-line position, percent from top (15..50)
  history: [], // last 10 distinct scripts: [{ text, ts }] newest first
};

function readSettings() {
  try {
    const raw = fs.readFileSync(SETTINGS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function writeSettings(next) {
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.error('[teleprompter] failed to write settings:', err);
    return false;
  }
}

let settings = readSettings();

// ---- Window ------------------------------------------------------------
let win = null;

function computeDefaultBounds() {
  const { workArea } = screen.getPrimaryDisplay();
  const width = Math.round(workArea.width * 0.62);
  const height = 240;
  const x = Math.round(workArea.x + (workArea.width - width) / 2);
  const y = workArea.y; // docked to the very top, under the webcam
  return { x, y, width, height };
}

function createWindow() {
  const bounds =
    settings.bounds && typeof settings.bounds.width === 'number'
      ? settings.bounds
      : computeDefaultBounds();

  win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 360,
    minHeight: 160,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    fullscreenable: false,
    title: 'Teleprompter',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true, // preload only uses contextBridge/ipcRenderer — sandbox-safe (review F6)
    },
  });

  // PIN MODE (📌): pinned = float above EVERYTHING incl. fullscreen apps
  // (recording mode); unpinned = a normal window that goes behind whatever
  // the user is working in. Persisted; toggled from the grip (P key).
  applyPinned(settings.pinned !== false);
  // Required for joining OTHER apps' fullscreen Spaces as an overlay: the
  // window itself must never be fullscreenable, and the app must be an
  // accessory (dock hidden — see whenReady). Without both, macOS confines
  // the panel to the desktop Space.
  win.setFullScreenable(false);

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Persist window geometry when the user drags/resizes the panel.
  const persistBounds = () => {
    if (!win) return;
    settings.bounds = win.getBounds();
    writeSettings(settings);
  };
  win.on('moved', persistBounds);
  win.on('resized', persistBounds);

  win.on('closed', () => {
    win = null;
  });

  if (SELFTEST) {
    runSelfTest();
  }
}

// ---- Global hotkey -----------------------------------------------------
// Cmd+Shift+T toggles the panel. Hide via win.hide() (NOT minimize) so the
// re-summon is instant. Show with showInactive() so summoning does not rip
// focus away from the app the user is recording in — see README for the
// focus tradeoff and how EDIT typing still works.
function applyPinned(pinned) {
  if (!win) return;
  if (pinned) {
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } else {
    // Normal-window mode: loses always-on-top AND workspace omnipresence,
    // so other apps stack over it and it stays on its own Space.
    win.setAlwaysOnTop(false);
    win.setVisibleOnAllWorkspaces(false);
  }
}

function toggleWindow() {
  if (!win) return;
  const pinned = settings.pinned !== false;
  if (win.isVisible()) {
    win.hide();
  } else if (pinned) {
    win.showInactive();
    applyPinned(true);
  } else {
    // Unpinned summon: raise + focus like a normal app window (showInactive
    // would leave it buried behind the frontmost app).
    win.show();
  }
}

function registerShortcuts() {
  globalShortcut.register('CommandOrControl+Shift+T', toggleWindow);
}

// ---- IPC ---------------------------------------------------------------
ipcMain.handle('settings:get', () => settings);

ipcMain.handle('settings:save', (_evt, partial) => {
  settings = { ...settings, ...(partial || {}) };
  return writeSettings(settings);
});

ipcMain.on('window:hide', () => {
  if (win) win.hide();
});

ipcMain.on('window:setPinned', (_evt, pinned) => {
  settings.pinned = !!pinned;
  writeSettings(settings);
  applyPinned(settings.pinned);
});

// ---- Self-test ---------------------------------------------------------
// Headless verification path for a GUI: launch, wait for the prompter to be
// scrolling, snapshot the real reading experience + a JSON of the window
// state, then quit. This is how the orchestrator "sees" the app.
function runSelfTest() {
  const shotPath = '/tmp/teleprompter-selftest.png';
  const editShotPath = '/tmp/teleprompter-selftest-edit.png';
  const jsonPath = '/tmp/teleprompter-selftest.json';

  const finish = async () => {
    try {
      const image = await win.webContents.capturePage();
      fs.writeFileSync(shotPath, image.toPNG());
    } catch (err) {
      console.error('[teleprompter] selftest capture failed:', err);
    }
    // Second capture: flip to the EDIT view (with a seeded history entry) so
    // the edit-view polish is verifiable too. The renderer seeds a history
    // row and switches views on this message; give it a beat to paint.
    try {
      win.webContents.send('selftest:edit');
      await new Promise((r) => setTimeout(r, 600));
      const editImage = await win.webContents.capturePage();
      fs.writeFileSync(editShotPath, editImage.toPNG());
    } catch (err) {
      console.error('[teleprompter] selftest edit capture failed:', err);
    }
    try {
      const info = {
        bounds: win ? win.getBounds() : null,
        alwaysOnTop: win ? win.isAlwaysOnTop() : null,
        visible: win ? win.isVisible() : null,
        level: 'screen-saver-requested',
      };
      fs.writeFileSync(jsonPath, JSON.stringify(info, null, 2), 'utf8');
      console.log('[teleprompter] selftest wrote', shotPath, jsonPath);
      console.log('[teleprompter] selftest info:', JSON.stringify(info));
    } catch (err) {
      console.error('[teleprompter] selftest json failed:', err);
    }
    app.quit();
  };

  // Tell the renderer to load a demo script and start scrolling in PROMPT
  // view, then capture after it has had time to paint + scroll a little.
  win.webContents.once('did-finish-load', () => {
    win.webContents.send('selftest:activate');
    setTimeout(finish, 2500);
  });
}

// ---- Lifecycle ---------------------------------------------------------
let tray = null;

function createTray() {
  // Text-glyph tray (no image asset needed on macOS). This replaces the
  // dock icon as the quit affordance now that the app runs as an accessory.
  tray = new Tray(nativeImage.createEmpty());
  tray.setTitle('▤');
  tray.setToolTip('Teleprompter — ⌘⇧T to show/hide');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show / Hide  (⌘⇧T)', click: toggleWindow },
      { type: 'separator' },
      { label: 'Quit Teleprompter', click: () => app.quit() },
    ])
  );
}

app.whenReady().then(() => {
  // Accessory mode: hiding the dock icon is what LETS the panel float over
  // OTHER apps' fullscreen Spaces (macOS only grants that to menu-bar/
  // accessory apps). The tray icon replaces the dock as the quit handle.
  if (app.dock) app.dock.hide();

  // Voice mode's mic (getUserMedia) needs the session to allow the 'media'
  // permission; on macOS the OS still shows its own TCC mic prompt on first
  // use. Without this, Electron can silently deny the renderer's request.
  // Everything else stays denied — this is a read-a-script widget.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(permission === 'media');
  });

  createWindow();
  registerShortcuts();
  createTray();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Keep running when the panel is hidden — this is a widget, not a
// document app. Quit via the ▤ menu-bar icon or Cmd+Q while focused.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
