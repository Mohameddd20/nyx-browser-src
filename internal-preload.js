'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('nyx', {
  get: () => ipcRenderer.invoke('internal:get'),
  call: (method, args) => ipcRenderer.invoke('internal:call', Object.assign({ method }, args || {})),
  onData: (fn) => ipcRenderer.on('internal:data', (_e, data) => fn(data))
});
