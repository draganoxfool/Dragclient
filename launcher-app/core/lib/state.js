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
    clientData: path.join(instance, 'dragclient'),
    natives: path.join(base, 'versions', '1.8.9', 'natives'),
  };
}

module.exports = { state, init, ensureInit, getState, defaultDataDir, paths, log };
