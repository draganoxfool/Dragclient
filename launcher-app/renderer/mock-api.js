'use strict';

/*
 * Mock implementation of the launcher API contract (see .agents/00-CONTRACT.md
 * section 5). Loaded when the preload does not expose the real core API, so the
 * whole interface can run and be tested without the Java core. The core
 * integration replaces this file's data; nothing here talks to a network.
 */
(() => {
  const existing = window.drag || {};
  if (existing.hasCore) return; // real IPC backend is present

  // The preload exposes native window controls through a frozen bridge object
  // (contextBridge freezes it), so compose a fresh window.drag here.
  const bridge = window.dragBridge || existing;

  const listeners = { progress: [], status: [], auth: [], update: [], maintenance: [] };
  const emit = (name, payload) => {
    for (const cb of listeners[name] || []) {
      try {
        cb(payload);
      } catch (error) {
        console.error(error);
      }
    }
  };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const clone = (value) => JSON.parse(JSON.stringify(value));

  const accounts = [
    { id: 'ms-alex', type: 'microsoft', name: 'Alex', uuid: '6f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b', active: true },
    { id: 'off-steve', type: 'offline', name: 'Steve', uuid: '00000000-0000-3000-8000-000000000000', active: false },
  ];

  const settings = {
    accent: '#ffffff',
    bgMotion: true,
    reduceMotion: false,
    uiScale: 100,
    msAppId: '',
    memoryMb: 3072,
    javaPath: null,
    modJarPath: null,
    autoUpdate: true,
    showMySkin: true,
  };

  let status = { state: 'idle', text: 'Minecraft 1.8.9. Up to date.' };

  const mods = [
    { id: 'fps', name: 'FPS display', description: 'Shows your frame rate on screen', category: 'hud', enabled: true },
    { id: 'keystrokes', name: 'Keystrokes', description: 'Shows keys and mouse buttons as you press them', category: 'hud', enabled: true },
    { id: 'cps', name: 'CPS counter', description: 'Clicks per second', category: 'hud', enabled: true },
    { id: 'armor', name: 'Armor status', description: 'Durability of worn armor', category: 'hud', enabled: false },
    { id: 'sprint', name: 'Toggle sprint', description: 'Hold sprint without holding the key', category: 'utility', enabled: true },
    { id: 'zoom', name: 'Zoom', description: 'Press C to zoom, scroll to adjust', category: 'visual', enabled: false },
    { id: 'combo', name: 'Combo counter', description: 'Counts your consecutive hits', category: 'pvp', enabled: true },
    { id: 'hitcolor', name: 'Hit color', description: 'Changes the color of the damage flash', category: 'pvp', enabled: false },
    { id: 'resources', name: 'Resource counter', description: 'Iron, gold, diamonds and emeralds you carry', category: 'pvp', enabled: true },
    { id: 'crosshair', name: 'Custom crosshair', description: 'Shape, size and color', category: 'visual', enabled: true },
    { id: 'skybox', name: 'Skybox', description: 'Replace the overworld sky', category: 'visual', enabled: false },
    { id: 'freelook', name: 'Freelook', description: 'Look around without turning; off on servers that forbid it', category: 'utility', enabled: false },
    { id: 'waypoints', name: 'Waypoints', description: 'Saved per server', category: 'utility', enabled: true },
  ];

  const externalMods = [
    { id: 'ksyxis', name: 'Ksyxis', version: '1.4.6', description: 'Skips loading the spawn chunks, so worlds open faster and use less memory.', installed: false, enabled: false, requiresRestart: true, safeMode: false },
    { id: 'phosphor-legacy', name: 'Phosphor-Legacy', version: '0.1.5+1.8.9', description: 'Asynchronous lighting engine. Removes lighting stutter while chunks load.', installed: false, enabled: false, requiresRestart: true, safeMode: false },
    { id: 'optifabric', name: 'OptiFabric', version: '2.3.6+1.3.1-1.13.2', description: 'Loads OptiFine into Legacy Fabric. Turn on OptiFine at the same time.', installed: false, enabled: false, requiresRestart: true, safeMode: false },
    { id: 'optifine', name: 'OptiFine', version: '1.8.9 HD U M5', description: 'OptiFine for 1.8.9, from the official OptiFine site. OptiFabric is installed with it.', installed: false, enabled: false, requiresRestart: true, safeMode: false },
  ];
  let safeMode = false;

  // Browser preview: read the same generated catalog.json the real launcher embeds.
  let cosmetics = [];
  let cosmeticsLoaded = null;
  const equippedBySlot = new Map();

  function loadCosmetics() {
    if (cosmeticsLoaded) return cosmeticsLoaded;
    cosmeticsLoaded = fetch('cosmetics/catalog.json')
      .then((response) => {
        if (!response.ok) throw new Error(`The cosmetic catalog could not be loaded (HTTP ${response.status}).`);
        return response.json();
      })
      .then((catalog) => {
        const items = Array.isArray(catalog.items) ? catalog.items : [];
        cosmetics = items.map((item) => ({
          ...item,
          equipped: equippedBySlot.get(item.type) === item.id,
        }));
        return cosmetics;
      });
    return cosmeticsLoaded;
  }
  loadCosmetics().catch(() => {});

  function setup() {
    return {
      version: '1.8.9',
      profile: 'Default',
      modsOn: mods.filter((mod) => mod.enabled).length,
      cosmeticsWorn: cosmetics.filter((cosmetic) => cosmetic.equipped).length,
      memoryMb: settings.memoryMb,
    };
  }

  function activeAccount() {
    return accounts.find((account) => account.active) || accounts[0] || null;
  }

  let playToken = 0;
  let authTimer = null;
  let failNext = false;

  async function play() {
    if (status.state === 'installing' || status.state === 'launching' || status.state === 'playing') return;
    const token = ++playToken;
    if (failNext) {
      failNext = false;
      status = { state: 'error', text: 'The download was interrupted. Check your connection and try again.' };
      emit('status', status);
      return;
    }

    status = { state: 'installing', text: 'Minecraft 1.8.9. Downloading.' };
    emit('status', status);

    const steps = [
      { stage: 'manifest', percent: 4, text: 'Checking version files' },
      { stage: 'client', percent: 18, text: 'Downloading client' },
      { stage: 'libraries', percent: 44, text: 'Downloading libraries' },
      { stage: 'libraries', percent: 62, text: 'Downloading libraries' },
      { stage: 'assets', percent: 78, text: 'Downloading assets' },
      { stage: 'assets', percent: 92, text: 'Downloading assets' },
      { stage: 'fabric', percent: 97, text: 'Preparing Legacy Fabric' },
      { stage: 'mod', percent: 100, text: 'Adding Drag Client' },
    ];
    for (const step of steps) {
      await sleep(230);
      if (token !== playToken) return;
      emit('progress', step);
    }

    await sleep(300);
    if (token !== playToken) return;
    status = { state: 'launching', text: 'Minecraft 1.8.9. Launching.' };
    emit('status', status);

    await sleep(900);
    if (token !== playToken) return;
    status = { state: 'playing', text: 'Minecraft 1.8.9. Running.' };
    emit('status', status);

    await sleep(2400);
    if (token !== playToken) return;
    status = { state: 'idle', text: 'Minecraft 1.8.9. Up to date.' };
    emit('status', status);
  }

  const api = {
    hasCore: false,

    state: {
      get: () => ({
        version: '1.8.9',
        launcherVersion: '1.26.10',
        status: clone(status),
        accounts: clone(accounts),
        settings: clone(settings),
        bundledMicrosoftSignIn: false,
        setup: setup(),
        update: { type: 'idle', ok: true, available: false, current: '1.26.10', version: '', error: null },
        maintenance: {
          version: '1.26.10',
          packaged: true,
          portable: false,
          canUninstall: true,
          canReinstallLauncher: true,
          gameRunning: false,
        },
      }),
    },

    play,

    on(name, cb) {
      if (!listeners[name]) listeners[name] = [];
      listeners[name].push(cb);
      return () => {
        const index = listeners[name].indexOf(cb);
        if (index >= 0) listeners[name].splice(index, 1);
      };
    },

    accounts: {
      list: () => clone(accounts),
      async addOffline(name) {
        const clean = String(name || '').trim();
        if (clean.length < 3 || clean.length > 16) {
          throw new Error('Enter a username between 3 and 16 characters.');
        }
        if (accounts.some((account) => account.name.toLowerCase() === clean.toLowerCase())) {
          throw new Error('That account is already in the list.');
        }
        const id = `off-${clean.toLowerCase()}`;
        accounts.push({
          id,
          type: 'offline',
          name: clean,
          uuid: `00000000-0000-3000-8000-${clean.toLowerCase().padEnd(12, '0').slice(0, 12)}`,
          active: false,
        });
        return clone(accounts);
      },
      async addMicrosoft() {
        if (authTimer) clearTimeout(authTimer);
        const code = 'K7QP-9XDR';
        setTimeout(() => {
          emit('auth', { userCode: code, verificationUri: 'https://microsoft.com/link' });
        }, 50);
        authTimer = setTimeout(() => {
          authTimer = null;
          const existingMs = accounts.find((account) => account.id === 'ms-second');
          if (!existingMs) {
            accounts.push({
              id: 'ms-second',
              type: 'microsoft',
              name: 'DragPlayer',
              uuid: '9b8c7d6e-5f40-4a3b-8c2d-1e0f3a4b5c6d',
              active: false,
            });
          }
          emit('auth', { done: true });
        }, 6000);
        return { started: true };
      },
      cancelMicrosoft() {
        if (authTimer) clearTimeout(authTimer);
        authTimer = null;
        emit('auth', { done: true });
      },
      async remove(id) {
        const index = accounts.findIndex((account) => account.id === id);
        if (index < 0) return clone(accounts);
        const wasActive = accounts[index].active;
        accounts.splice(index, 1);
        if (wasActive && accounts.length) accounts[0].active = true;
        return clone(accounts);
      },
      async setActive(id) {
        for (const account of accounts) account.active = account.id === id;
        return clone(accounts);
      },
    },

    updates: {
      check: async () => {
        const result = { type: 'latest', ok: true, available: false, current: '1.26.10', version: '1.26.10', error: null };
        emit('update', result);
        return result;
      },
      install: async () => ({ started: true }),
    },

    maintenance: {
      get: async () => ({
        version: '1.26.10',
        packaged: true,
        portable: false,
        canUninstall: true,
        canReinstallLauncher: true,
        gameRunning: false,
      }),
      reinstallMod: async () => ({ ok: true, changed: true, path: 'mock/dragclient-1.8.9.jar' }),
      reinstallLauncher: async () => {
        emit('maintenance', {
          action: 'reinstall-launcher',
          state: 'downloading',
          percent: 42,
          text: 'Downloading the launcher installer',
        });
        return { ok: true, version: '1.26.10', path: 'mock/installer.exe' };
      },
      uninstall: async () => {
        emit('maintenance', { action: 'uninstall', state: 'launching', percent: 100, text: 'Starting the uninstaller' });
        return { started: true };
      },
    },

    settings: {
      get: () => clone(settings),
      async set(patch) {
        Object.assign(settings, patch || {});
        return clone(settings);
      },
    },

    mods: {
      list: () => clone(mods),
      async toggle(id, enabled) {
        const mod = mods.find((entry) => entry.id === id);
        if (mod) mod.enabled = Boolean(enabled);
        return clone(mods);
      },
      external: {
        list: () => clone(externalMods),
        async install(id) {
          const mod = externalMods.find((entry) => entry.id === id);
          if (!mod) throw new Error(`There is no optional mod called "${id}".`);
          if (id === 'optifine') {
            const fabric = externalMods.find((entry) => entry.id === 'optifabric');
            if (fabric) {
              fabric.installed = true;
              fabric.enabled = true;
            }
          }
          const changed = !mod.installed;
          mod.installed = true;
          mod.enabled = true;
          return { id: mod.id, installed: true, changed, fromCache: false };
        },
        async remove(id) {
          const mod = externalMods.find((entry) => entry.id === id);
          if (!mod) throw new Error(`There is no optional mod called "${id}".`);
          const changed = mod.installed;
          mod.installed = false;
          mod.enabled = false;
          return { id: mod.id, installed: false, changed };
        },
        safeMode: {
          get: () => safeMode,
          set(enabled) {
            safeMode = Boolean(enabled);
            return safeMode;
          },
        },
      },
    },

    cosmetics: {
      async skin() {
        return null;
      },
      async list() {
        await loadCosmetics();
        return clone(cosmetics);
      },
      async equip(id, equipped) {
        await loadCosmetics();
        const cosmetic = cosmetics.find((entry) => entry.id === id);
        if (cosmetic) {
          if (equipped) equippedBySlot.set(cosmetic.type, id);
          else if (equippedBySlot.get(cosmetic.type) === id) equippedBySlot.delete(cosmetic.type);
          for (const entry of cosmetics) {
            entry.equipped = equippedBySlot.get(entry.type) === entry.id;
          }
        }
        return clone(cosmetics);
      },
    },

    shell: {
      openFolder: async () => null,
      openLogs: async () => null,
      copyText: async (text) => {
        try {
          await navigator.clipboard.writeText(String(text));
        } catch {
          const area = document.createElement('textarea');
          area.value = String(text);
          document.body.appendChild(area);
          area.select();
          document.execCommand('copy');
          area.remove();
        }
      },
    },

    win: {
      minimize: () => {},
      maximize: () => {},
      close: () => {},
      setZoom: (percent) => {
        document.documentElement.style.zoom = String(Number(percent) / 100);
      },
    },

    // Test hooks for the selftest only.
    _mock: {
      emit,
      failNextPlay() {
        failNext = true;
      },
      activeAccount,
    },
  };

  const merged = Object.assign({}, bridge, api);
  // A native Tauri bridge (Phase 2 shell) keeps its real window and shell
  // controls; the mock only supplies the core data.
  if (bridge.native) {
    merged.win = bridge.win;
    merged.shell = bridge.shell;
  }
  window.drag = merged;
})();
