'use strict';

const { contextBridge, ipcRenderer, webFrame } = require('electron');

// --selftest runs the UI against renderer/mock-api.js so the screenshots never
// download or launch anything. A normal run gets the real core through IPC.
const SELFTEST = process.argv.includes('--drag-selftest');

function cleanMessage(error, channel) {
  let message = String(error && error.message ? error.message : error);
  message = message.replace(new RegExp(`^Error invoking remote method '${channel}':\\s*`), '');
  message = message.replace(/^Error:\s*/, '');
  return message;
}

const invoke = async (channel, ...args) => {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch (error) {
    throw new Error(cleanMessage(error, channel));
  }
};

const listen = (channel, callback) => {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('dragBridge', {
  hasCore: !SELFTEST,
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
    openFolder: () => invoke('shell:open-folder'),
    openLogs: () => invoke('shell:open-logs'),
    copyText: (text) => invoke('clipboard:write', text),
  },
});

if (!SELFTEST) {
  contextBridge.exposeInMainWorld('drag', {
    hasCore: true,

    state: {
      get: () => invoke('drag:state'),
    },

    play: () => invoke('drag:play'),

    on(name, callback) {
      const allowed = {
        progress: 'drag:progress',
        status: 'drag:status',
        auth: 'drag:auth',
        update: 'drag:update',
        maintenance: 'drag:maintenance',
      };
      if (!allowed[name] || typeof callback !== 'function') return () => {};
      return listen(allowed[name], callback);
    },

    accounts: {
      list: () => invoke('drag:accounts-list'),
      addOffline: (name) => invoke('drag:accounts-add-offline', name),
      addMicrosoft: () => invoke('drag:accounts-add-microsoft'),
      cancelMicrosoft: () => invoke('drag:accounts-cancel-microsoft'),
      remove: (id) => invoke('drag:accounts-remove', id),
      setActive: (id) => invoke('drag:accounts-active', id),
    },

    settings: {
      get: () => invoke('drag:settings-get'),
      set: (patch) => invoke('drag:settings-set', patch),
    },

    mods: {
      list: () => invoke('drag:mods-list'),
      toggle: (id, enabled) => invoke('drag:mods-toggle', id, enabled),
      external: {
        list: () => invoke('drag:mods-external-list'),
        install: (id) => invoke('drag:mods-external-install', id),
        remove: (id) => invoke('drag:mods-external-remove', id),
        safeMode: {
          get: () => invoke('drag:mods-external-safe-mode-get'),
          set: (enabled) => invoke('drag:mods-external-safe-mode-set', enabled),
        },
      },
    },

    cosmetics: {
      list: () => invoke('drag:cosmetics-list'),
      equip: (id, equipped) => invoke('drag:cosmetics-equip', id, equipped),
    },

    updates: {
      check: () => invoke('drag:update-check'),
      install: () => invoke('drag:update-install'),
    },

    maintenance: {
      get: () => invoke('drag:maintenance'),
      reinstallMod: () => invoke('drag:maintenance-reinstall-mod'),
      reinstallLauncher: () => invoke('drag:maintenance-reinstall-launcher'),
      uninstall: (options) => invoke('drag:maintenance-uninstall', options),
    },

    shell: {
      openFolder: () => invoke('shell:open-folder'),
      openLogs: () => invoke('shell:open-logs'),
      copyText: (text) => invoke('clipboard:write', text),
    },

    win: {
      minimize: () => ipcRenderer.send('win:minimize'),
      maximize: () => ipcRenderer.send('win:maximize'),
      close: () => ipcRenderer.send('win:close'),
      setZoom: (percent) => {
        const value = Number(percent);
        if (Number.isFinite(value)) webFrame.setZoomFactor(value / 100);
      },
    },
  });
}
