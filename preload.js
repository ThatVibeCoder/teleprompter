'use strict';

// Minimal, explicit bridge. contextIsolation is ON and nodeIntegration is
// OFF, so the renderer only ever sees exactly these functions.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('teleprompter', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (partial) => ipcRenderer.invoke('settings:save', partial),
  hide: () => ipcRenderer.send('window:hide'),
  setPinned: (pinned) => ipcRenderer.send('window:setPinned', pinned),
  // Main tells the renderer to enter selftest mode (demo script + auto-play).
  onSelfTest: (cb) => ipcRenderer.on('selftest:activate', () => cb()),
  // Main asks the renderer to switch to the EDIT view (with seeded history)
  // for the second selftest screenshot.
  onSelfTestEdit: (cb) => ipcRenderer.on('selftest:edit', () => cb()),
});
