const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('prueba', { do: (what, arg) => ipcRenderer.invoke('prueba', what, arg), data: (what, arg) => ipcRenderer.invoke('prueba-datos', what, arg), on: (fn) => ipcRenderer.on('prueba', (_, d) => fn(d)) });
