'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * Process-wide core configuration. `init()` is called once by the Electron main
 * process (or by cli.js); tests call it with a temporary directory.
 */
const state = {
  dataDir: null,
  crypto: null,
  log: (...args) => console.log(...args),
  accounts: null,
  lastProcess: null,
};

function defaultDataDir() {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, '.dragclient');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'dragclient');
  }
  return path.join(os.homedir(), '.dragclient');
}

function init(options) {
  const opts = options || {};
  const dataDir = path.resolve(opts.dataDir || defaultDataDir());
  fs.mkdirSync(dataDir, { recursive: true });

  state.dataDir = dataDir;
  state.crypto = opts.crypto || null;
  state.log = typeof opts.log === 'function' ? opts.log : (...args) => console.log(...args);
  // Force a fresh account store bound to the new data directory.
  state.accounts = null;
  return state;
}

function ensureInit() {
  if (!state.dataDir) init();
  return state;
}

function getState() {
  return ensureInit();
}

function log(...args) {
  try {
    state.log(...args);
  } catch (_) {
    // Logging must never break a download or a launch.
  }
}

/** Prefer the new client data folder, keep using a legacy one until it is migrated. */
function resolveClientData(instance) {
  const modern = path.join(instance, 'dragclient');
  const legacy = path.join(instance, 'coolclient');
  if (fs.existsSync(modern)) return modern;
  if (fs.existsSync(legacy)) return legacy;
  return modern;
}

const CLIENT_DATA_ENTRIES = ['profiles', 'client.json', 'cosmetics.json', 'cosmetics', 'waypoints.json', 'skyboxes'];

/**
 * Moves an old `<instance>/coolclient` folder to `<instance>/dragclient` once. Called before a
 * launch so the game and the launcher always agree on one folder. Returns whether it migrated.
 */
function migrateLegacyClientData() {
  const instance = paths().instance;
  const modern = path.join(instance, 'dragclient');
  const legacy = path.join(instance, 'coolclient');
  if (fs.existsSync(modern) || !fs.existsSync(legacy)) return false;
  try {
    fs.renameSync(legacy, modern);
  } catch (error) {
    fs.mkdirSync(modern, { recursive: true });
    for (const name of CLIENT_DATA_ENTRIES) {
      const source = path.join(legacy, name);
      if (fs.existsSync(source)) fs.cpSync(source, path.join(modern, name), { recursive: true });
    }
  }
  log(`[core] Moved client data from ${legacy} to ${modern}`);
  return true;
}

/** All filesystem locations used by the core, derived from the active dataDir. */
function paths() {
  const base = getState().dataDir;
  const instance = path.join(base, 'instances', '1.8.9');
  return {
    dataDir: base,
    launcherConfig: path.join(base, 'launcher.json'),
    accounts: path.join(base, 'accounts.json'),
    runtime: path.join(base, 'runtime'),
    versions: path.join(base, 'versions'),
    libraries: path.join(base, 'libraries'),
    assets: path.join(base, 'assets'),
    instances: path.join(base, 'instances'),
    instance,
    mods: path.join(instance, 'mods'),
    instanceLogs: path.join(instance, 'logs'),
    gameLog: path.join(instance, 'logs', 'launcher.log'),
    clientData: resolveClientData(instance),
    natives: path.join(base, 'versions', '1.8.9', 'natives'),
  };
}

module.exports = {
  state, init, ensureInit, getState, defaultDataDir, paths, log,
  resolveClientData, migrateLegacyClientData,
};
