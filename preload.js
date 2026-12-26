const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('bureau', {
  ring: on => ipcRenderer.send('ring', on),
  position: () => ipcRenderer.invoke('position'),
  quit: () => ipcRenderer.send('quit'),
  save: d => ipcRenderer.invoke('save', d),
  load: () => ipcRenderer.invoke('load')
});
