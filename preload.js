'use strict';

// Minimal, explicit bridge. contextIsolation is ON and nodeIntegration is
// OFF, so the renderer only ever sees exactly these functions.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('teleprompter', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (partial) => ipcRenderer.invoke('settings:save', partial),
  hide: () => ipcRenderer.send('window:hide'),
  // Main tells the renderer to enter selftest mode (demo script + auto-play).
  onSelfTest: (cb) => ipcRenderer.on('selftest:activate', () => cb()),
});
