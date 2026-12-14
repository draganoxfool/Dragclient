'use strict';

/**
 * Connects the Electron main process to the Drag Client core.
 *
 * All privileged work (files, downloads, launching, token storage) happens here.
 * The renderer only sees the small API in preload.js and never gets Node access.
 */

const { app, ipcMain, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const core = require('./core');

const SETTINGS_FILE = 'launcher.json';
const DEFAULT_SETTINGS = {
  accent: '#ffffff',
  bgMotion: true,
  reduceMotion: false,
  uiScale: 100,
  msAppId: '',
  memoryMb: 3072,
  javaPath: null,
  modJarPath: null,
  autoUpdate: false,
};

/** Placeholder until the update files are hosted. Only a version check, no download yet. */
const UPDATE_URL = 'https://updates.dragclient.example/latest.json';

const STATUS_IDLE = { state: 'idle', text: 'Minecraft 1.8.9. Ready.' };

let dataDir = null;
let settings = { ...DEFAULT_SETTINGS };
let status = { ...STATUS_IDLE };
let ready = false;
let auth = null;
let getWindow = () => null;
let statusHook = null;

function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.map(String).join(' ')}\n`;
  try {
    if (dataDir) fs.appendFileSync(path.join(dataDir, 'launcher.log'), line);
  } catch (_) { /* logging must never break a launch */ }
  console.log(line.trimEnd());
}

function encryption() {
  try {
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      return {
        encrypt: (value) => safeStorage.encryptString(String(value)).toString('base64'),
        decrypt: (value) => safeStorage.decryptString(Buffer.from(String(value), 'base64')),
      };
    }
  } catch (error) {
    log('[core] OS encryption is not available:', error.message);
  }
  return null;
}

function init() {
  // --data-dir is for development and tests; normal runs use %APPDATA%\.dragclient.
  const index = process.argv.indexOf('--data-dir');
  const override = index >= 0 ? process.argv[index + 1] : null;
  dataDir = override
    ? path.resolve(override)
    : path.join(app.getPath('appData'), '.dragclient');
  fs.mkdirSync(dataDir, { recursive: true });
  core.init({ dataDir, crypto: encryption(), log });
  loadSettings();
  ready = true;
  log(`[launcher] Data folder ${dataDir}; ${core.accounts.list().length} account(s), ${core.mods.list().length} modules.`);
}

function settingsPath() {
  return path.join(dataDir, SETTINGS_FILE);
}

function cleanSettings(raw) {
  const next = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return next;

  if (typeof raw.accent === 'string' && /^#[0-9a-f]{6}$/i.test(raw.accent)) next.accent = raw.accent;
  if (typeof raw.bgMotion === 'boolean') next.bgMotion = raw.bgMotion;
  if (typeof raw.reduceMotion === 'boolean') next.reduceMotion = raw.reduceMotion;
  if (Number.isFinite(Number(raw.uiScale))) next.uiScale = Math.max(50, Math.min(200, Math.round(Number(raw.uiScale))));
  if (typeof raw.msAppId === 'string') next.msAppId = raw.msAppId.trim().slice(0, 100);
  if (Number.isFinite(Number(raw.memoryMb))) next.memoryMb = Math.max(512, Math.min(16384, Math.round(Number(raw.memoryMb))));
  if (typeof raw.javaPath === 'string' && raw.javaPath.trim()) next.javaPath = raw.javaPath.trim();
  if (typeof raw.modJarPath === 'string' && raw.modJarPath.trim()) next.modJarPath = raw.modJarPath.trim();
  if (typeof raw.autoUpdate === 'boolean') next.autoUpdate = raw.autoUpdate;
  return next;
}

function loadSettings() {
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
  } catch (_) {
    raw = null;
  }
  settings = cleanSettings(raw);
}

function saveSettings() {
  const file = settingsPath();
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
  fs.renameSync(temp, file);
}

function getSettings() {
  return { ...settings };
}

function versionParts(value) {
  return String(value || '0').split(/[^0-9]+/).filter(Boolean).map((part) => parseInt(part, 10) || 0);
}

function isNewerVersion(remote, local) {
  const a = versionParts(remote);
  const b = versionParts(local);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

/** One version check against the update file. No download or install yet. */
async function checkForUpdates() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(UPDATE_URL, { signal: controller.signal, headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const version = typeof data.version === 'string' ? data.version.trim() : '';
    if (!version) throw new Error('The update file has no version.');
    return {
      ok: true,
      available: isNewerVersion(version, app.getVersion()),
      version,
      url: typeof data.url === 'string' ? data.url : '',
      notes: typeof data.notes === 'string' ? data.notes : '',
      current: app.getVersion(),
    };
  } catch (error) {
    return {
      ok: false,
      available: false,
      current: app.getVersion(),
      error: error && error.name === 'AbortError' ? 'The update server did not answer.' : String(error && error.message ? error.message : error),
    };
  } finally {
    clearTimeout(timer);
  }
}

function patchSettings(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return getSettings();
  const next = cleanSettings({ ...settings, ...patch });
  settings = next;
  saveSettings();
  return getSettings();
}

function activeProfile() {
  try {
    const file = path.join(core._paths().clientData, 'client.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && typeof data.profile === 'string' && data.profile.trim()) return data.profile.trim();
  } catch (_) { /* no profile yet */ }
  return 'Default';
}

function setup() {
  const mods = core.mods.list();
  const cosmetics = core.cosmetics.list();
  return {
    version: core.VERSION,
    profile: activeProfile(),
    modsOn: mods.filter((mod) => mod.enabled).length,
    cosmeticsWorn: cosmetics.filter((cosmetic) => cosmetic.equipped).length,
    memoryMb: settings.memoryMb,
  };
}

function send(channel, payload) {
  const win = getWindow();
  if (!win || win.isDestroyed()) return;
  win.webContents.send(channel, payload);
}

function setStatus(next) {
  status = { state: next.state, text: String(next.text || '') };
  send('drag:status', status);
  if (statusHook) {
    try { statusHook(status); } catch (error) { log('[core] status hook failed:', error.message); }
  }
}

/** Lets the main process react to game status, e.g. hide the launcher while playing. */
function onStatus(callback) {
  statusHook = typeof callback === 'function' ? callback : null;
}

/** A built jar in the dev tree, or the jar shipped next to the app resources. */
function defaultJar() {
  if (settings.modJarPath && fs.existsSync(settings.modJarPath)) return settings.modJarPath;

  const candidates = [];
  if (app.isPackaged) candidates.push(path.join(process.resourcesPath, 'dragclient.jar'));
  candidates.push(path.join(app.getAppPath(), '..', 'platform', 'v1_8_9', 'build', 'libs'));

  for (const candidate of candidates) {
    try {
      if (!fs.statSync(candidate).isDirectory()) {
        if (fs.statSync(candidate).isFile()) return candidate;
        continue;
      }
      const jars = fs.readdirSync(candidate)
        .filter((name) => /^dragclient-.*\.jar$/.test(name))
        .map((name) => path.join(candidate, name))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      if (jars.length) return jars[0];
    } catch (_) { /* try the next location */ }
  }
  candidates.push(path.join(process.resourcesPath || '', 'dragclient.jar'));
  return candidates.find((candidate) => {
    try { return fs.statSync(candidate).isFile(); } catch (_) { return false; }
  }) || null;
}

async function play() {
  if (status.state === 'installing' || status.state === 'launching' || status.state === 'playing') return status;

  const jar = defaultJar();
  if (!jar) {
    setStatus({ state: 'error', text: 'The Drag Client mod is missing. Reinstall the launcher.' });
    return status;
  }

  status = { state: 'installing', text: 'Preparing Minecraft 1.8.9' };
  send('drag:status', status);

  try {
    await core.mods.sync(jar);
  } catch (error) {
    setStatus({ state: 'error', text: error.message || 'The Drag Client mod could not be copied.' });
    return status;
  }

  core.play({
    memoryMb: settings.memoryMb,
    javaPath: settings.javaPath || undefined,
    modJarPath: jar,
    onProgress: (event) => send('drag:progress', event),
    onStatus: (event) => setStatus(event),
    onLog: (line) => {
      try { fs.appendFileSync(path.join(core._paths().instanceLogs, 'game.log'), `${line}\n`); } catch (_) { /* ignore */ }
    },
  }).catch((error) => {
    log('[core] launch failed:', error && error.message ? error.message : String(error));
    if (status.state !== 'error') setStatus({ state: 'error', text: error.message || 'Minecraft could not start.' });
  });

  return status;
}

async function addMicrosoft() {
  if (auth) return { started: true };
  const flow = await core.auth.microsoftStart({ appId: settings.msAppId || undefined });
  auth = flow;
  send('drag:auth', { userCode: flow.userCode, verificationUri: flow.verificationUri });
  flow.done.then(
    () => {
      auth = null;
      send('drag:auth', { done: true });
    },
    (error) => {
      auth = null;
      if (error && error.code === 'AUTH_DECLINED') send('drag:auth', { done: true });
      else send('drag:auth', { error: error && error.message ? error.message : 'Microsoft sign-in failed.' });
    },
  );
  return { started: true };
}

function cancelMicrosoft() {
  if (auth) {
    try { auth.cancel(); } catch (_) { /* already settled */ }
    auth = null;
  }
  send('drag:auth', { done: true });
}

function state() {
  return {
    version: core.VERSION,
    status: { ...status },
    accounts: core.accounts.list(),
    settings: getSettings(),
    setup: setup(),
  };
}

function register(getWindowFn) {
  getWindow = getWindowFn;

  ipcMain.handle('drag:state', () => state());
  ipcMain.handle('drag:play', () => play());

  ipcMain.handle('drag:accounts-list', () => core.accounts.list());
  ipcMain.handle('drag:accounts-add-offline', (_event, name) => {
    core.accounts.addOffline(name);
    return core.accounts.list();
  });
  ipcMain.handle('drag:accounts-remove', (_event, id) => {
    core.accounts.remove(String(id));
    return core.accounts.list();
  });
  ipcMain.handle('drag:accounts-active', (_event, id) => {
    core.accounts.setActive(String(id));
    return core.accounts.list();
  });
  ipcMain.handle('drag:accounts-add-microsoft', () => addMicrosoft());
  ipcMain.handle('drag:accounts-cancel-microsoft', () => cancelMicrosoft());

  ipcMain.handle('drag:settings-get', () => getSettings());
  ipcMain.handle('drag:settings-set', (_event, patch) => patchSettings(patch));

  ipcMain.handle('drag:mods-list', () => core.mods.list());
  ipcMain.handle('drag:mods-toggle', (_event, id, enabled) => core.mods.toggle(String(id), enabled));

  ipcMain.handle('drag:cosmetics-list', () => core.cosmetics.list());
  ipcMain.handle('drag:cosmetics-equip', (_event, id, equipped) => core.cosmetics.equip(String(id), equipped));

  ipcMain.handle('drag:folder', () => dataDir);
  ipcMain.handle('drag:update-check', () => checkForUpdates());

  if (settings.autoUpdate) {
    setTimeout(() => {
      checkForUpdates().then((result) => send('drag:update', result));
    }, 6000);
  }
}

module.exports = {
  init,
  register,
  state,
  play,
  onStatus,
  checkForUpdates,
  log,
  folder: () => dataDir,
  isReady: () => ready,
};
