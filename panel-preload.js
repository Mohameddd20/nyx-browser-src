'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('panel', {
  act: (msg) => ipcRenderer.send('panel:act', msg),
  onData: (fn) => ipcRenderer.on('panel:data', (_e, data) => fn(data))
});
