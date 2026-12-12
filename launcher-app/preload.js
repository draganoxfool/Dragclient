'use strict';

const { contextBridge, ipcRenderer, webFrame } = require('electron');

// Window chrome and shell access only. The game-facing API (state, play,
// accounts, mods, cosmetics, settings) is added by the core integration; until
// then the renderer builds window.drag from this bridge plus renderer/mock-api.js.
// contextBridge freezes exposed objects, so the renderer composes its own plain
// object instead of extending this one.
contextBridge.exposeInMainWorld('dragBridge', {
  hasCore: false,
  win: {
    minimize: () => ipcRenderer.send('win:minimize'),
    maximize: () => ipcRenderer.send('win:maximize'),
    close: () => ipcRenderer.send('win:close'),
    setZoom: (percent) => {
      const value = Number(percent);
      if (Number.isFinite(value)) webFrame.setZoomFactor(value / 100);
    },
  },
  shell: {
    openFolder: () => ipcRenderer.invoke('shell:open-folder'),
    copyText: (text) => ipcRenderer.invoke('clipboard:write', text),
  },
});
