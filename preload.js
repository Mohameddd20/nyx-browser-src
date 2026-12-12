'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('browser', {
  send: (msg) => ipcRenderer.send('ui', msg),
  onState: (fn) => ipcRenderer.on('state', (_e, state) => fn(state)),
  onFocusAddress: (fn) => ipcRenderer.on('focus-address', () => fn()),
  onLockFail: (fn) => ipcRenderer.on('lock-fail', (_e, r) => fn(r))
});
