'use strict';

/*
 * Renderer API adapter.
 *
 * Electron: preload.js exposes window.dragBridge and window.drag before this
 * file runs, so this file does nothing.
 *
 * Tauri 2: __TAURI__ is injected (withGlobalTauri). We expose window.dragBridge
 * with real window and shell controls, mapped to Rust commands in
 * src-tauri/src/lib.rs. Until the Rust core is wired in (Phase 4), the rest of
 * the API comes from renderer/mock-api.js, so the UI runs with mock data.
 */
(() => {
  const tauri = window.__TAURI__;
  if (!tauri || !tauri.core || typeof tauri.core.invoke !== 'function') return;
  if (window.dragBridge || window.drag) return;

  // The Rust core commands are live in src-tauri/src/lib.rs.
  const CORE_READY = true;

  const call = (command, args) => tauri.core.invoke(command, args || {});

  // The shared stylesheet uses -webkit-app-region for Electron. WebView2 does
  // not use it the same way, so each command becomes a no-drag area and the
  // top bar starts the drag through win_start_drag.
  const style = document.createElement('style');
  style.textContent = '*{-webkit-app-region:no-drag !important}';
  document.head.appendChild(style);

  const dragBridge = {
    hasCore: false,
    native: true,
    win: {
      minimize: () => call('win_minimize'),
      maximize: () => call('win_maximize'),
      close: () => call('win_close'),
      setZoom: (percent) => {
        const value = Number(percent);
        if (Number.isFinite(value)) call('win_zoom', { factor: value / 100 });
      },
    },
    shell: {
      openFolder: () => call('shell_open_folder'),
      openLogs: () => call('shell_open_logs'),
      copyText: (text) => call('clipboard_write', { text: String(text ?? '') }),
    },
  };
  window.dragBridge = dragBridge;

  const startDrag = (event) => {
    if (event.button !== 0) return;
    if (event.target.closest('button, a, input, select, textarea, .chip, .field')) return;
    call('win_start_drag');
  };

  const bindDrag = () => {
    const top = document.querySelector('.top');
    if (top && !top.dataset.tauriDrag) {
      top.dataset.tauriDrag = '1';
      top.addEventListener('mousedown', startDrag);
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindDrag);
  else bindDrag();

  if (!CORE_READY) return;

  // Full drag API backed by Rust commands and events.
  const invoke = async (command, args) => {
    try {
      return await call(command, args || {});
    } catch (error) {
      const message = String(error && error.message ? error.message : error);
      throw new Error(message.replace(/^Error:\s*/, ''));
    }
  };

  const listen = (name, callback) => {
    let unlisten = null;
    let active = true;
    tauri.event
      .listen(name, (event) => callback(event.payload))
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      })
      .catch(() => {});
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  };

  window.drag = {
    hasCore: true,
    state: { get: () => invoke('drag_state') },
    play: () => invoke('drag_play'),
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
      list: () => invoke('drag_accounts_list'),
      addOffline: (name) => invoke('drag_accounts_add_offline', { name }),
      addMicrosoft: () => invoke('drag_accounts_add_microsoft'),
      cancelMicrosoft: () => invoke('drag_accounts_cancel_microsoft'),
      remove: (id) => invoke('drag_accounts_remove', { id }),
      setActive: (id) => invoke('drag_accounts_active', { id }),
    },
    settings: {
      get: () => invoke('drag_settings_get'),
      set: (patch) => invoke('drag_settings_set', { patch }),
    },
    mods: {
      list: () => invoke('drag_mods_list'),
      toggle: (id, enabled) => invoke('drag_mods_toggle', { id, enabled }),
      external: {
        list: () => invoke('drag_mods_external_list'),
        install: (id) => invoke('drag_mods_external_install', { id }),
        remove: (id) => invoke('drag_mods_external_remove', { id }),
        safeMode: {
          get: () => invoke('drag_mods_external_safe_mode_get'),
          set: (enabled) => invoke('drag_mods_external_safe_mode_set', { enabled }),
        },
      },
    },
    cosmetics: {
      list: () => invoke('drag_cosmetics_list'),
      equip: (id, equipped) => invoke('drag_cosmetics_equip', { id, equipped }),
      skin: () => invoke('drag_account_skin'),
    },
    updates: {
      check: () => invoke('drag_update_check'),
      install: () => invoke('drag_update_install'),
    },
    maintenance: {
      get: () => invoke('drag_maintenance'),
      reinstallMod: () => invoke('drag_maintenance_reinstall_mod'),
      reinstallLauncher: () => invoke('drag_maintenance_reinstall_launcher'),
      uninstall: (options) => invoke('drag_maintenance_uninstall', { options }),
    },
    shell: dragBridge.shell,
    win: dragBridge.win,
  };
})();
