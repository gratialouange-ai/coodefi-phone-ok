const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('bureau', {
  ring: on => ipcRenderer.send('ring', on),
  position: () => ipcRenderer.invoke('position'),
  admin: d => ipcRenderer.invoke('admin', d),
  trouver: () => ipcRenderer.invoke('trouver'),
  plein: on => ipcRenderer.send('plein', on),
  quit: () => ipcRenderer.send('quit'),
  save: d => ipcRenderer.invoke('save', d),
  load: () => ipcRenderer.invoke('load')
});
