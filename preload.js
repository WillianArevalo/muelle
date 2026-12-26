const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('muelle', {
  call: (name, ...args) => ipcRenderer.invoke('api', name, ...args),
  on: (ch, fn) => { if (['log', 'step', 'focus', 'job', 'plan', 'runs', 'sites', 'update', 'db'].includes(ch)) ipcRenderer.on(ch, (_, d) => fn(d)); },
});
