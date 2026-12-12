'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('side', {
  state: () => ipcRenderer.invoke('side:state'),
  act: (msg) => ipcRenderer.invoke('side:act', msg),
  onPageChanged: (fn) => ipcRenderer.on('side:page', (_e, data) => fn(data))
});
