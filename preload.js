const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('bureau', {
  ring: on => ipcRenderer.send('ring', on),
  position: () => ipcRenderer.invoke('position'),
  admin: d => ipcRenderer.invoke('admin', d),
  trouver: () => ipcRenderer.invoke('trouver'),
  plein: on => ipcRenderer.send('plein', on),
  badge: (url, n) => ipcRenderer.send('badge', url, n),
  quit: () => ipcRenderer.send('quit'),
  save: d => ipcRenderer.invoke('save', d),
  load: () => ipcRenderer.invoke('load')
});
