'use strict';

/**
 * Connects the Electron main process to the Drag Client core.
 *
 * All privileged work (files, downloads, launching, token storage) happens here.
 * The renderer only sees the small API in preload.js and never gets Node access.
 */

const { app, ipcMain, safeStorage } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { autoUpdater } = require('electron-updater');

const core = require('./core');
const BUNDLED_MS_APP_ID = (() => {
  try {
    const value = require('./ms-default').appId;
    return typeof value === 'string' ? value.trim() : '';
  } catch (_) {
    return '';
  }
})();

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

const GITHUB_REPO = 'draganoxfool/Dragclient';
const GITHUB_LATEST_RELEASE = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const USER_AGENT = 'DragClient-Launcher';

const STATUS_IDLE = { state: 'idle', text: 'Minecraft 1.8.9. Ready.' };

let dataDir = null;
let settings = { ...DEFAULT_SETTINGS };
let status = { ...STATUS_IDLE };
let ready = false;
let auth = null;
let getWindow = () => null;
let statusHook = null;
let updaterConfigured = false;
let updaterTimer = null;
let updateDownloading = false;
let updateDownloaded = false;
let pendingUpdateVersion = '';
let deleteDataOnExit = false;
let updateState = {
  type: 'idle',
  ok: true,
  available: false,
  current: app.getVersion(),
  version: '',
  error: null,
};

function log(...args) {
  // Redact anything that looks like a session token before writing to disk.
  const redacted = args.map((arg) => String(arg).replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '********'));
  const line = `[${new Date().toISOString()}] ${redacted.join(' ')}\n`;
  try {
    if (dataDir) fs.appendFileSync(path.join(dataDir, 'launcher.log'), line);
  } catch (_) { /* logging must never break a launch */ }
  console.log(line.trimEnd());
}

function encryption() {
  try {
    if (safeStorage && process.platform === 'linux' && !safeStorage.isEncryptionAvailable()
        && typeof safeStorage.getSelectedStorageBackend === 'function'
        && safeStorage.getSelectedStorageBackend() === 'basic_text') {
      // Linux desktops that Electron does not recognise (for example Hyprland)
      // select the basic_text backend, which reports encryption as unavailable
      // until it is explicitly enabled. Electron still obfuscates tokens with
      // its built-in key, so Microsoft sign-in works without a keyring daemon.
      safeStorage.setUsePlainTextEncryption(true);
      log('[core] No system keyring detected; using Electron basic_text token storage.');
    }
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

function isPortable() {
  return Boolean(process.env.PORTABLE_EXECUTABLE_DIR);
}

function canAutoUpdate() {
  return app.isPackaged && !isPortable();
}

function errorText(error) {
  if (!error) return 'Unknown error';
  if (error.name === 'AbortError') return 'The update server did not answer.';
  return String(error.message ? error.message : error);
}

function sendUpdate(patch) {
  updateState = { ...updateState, ...patch, current: app.getVersion() };
  send('drag:update', { ...updateState });
  return { ...updateState };
}

function startUpdateDownload() {
  if (!canAutoUpdate() || updateDownloading || updateDownloaded) return updateState;
  updateDownloading = true;
  sendUpdate({
    type: 'downloading',
    ok: true,
    available: true,
    version: pendingUpdateVersion,
    percent: 0,
    error: null,
  });
  autoUpdater.downloadUpdate().catch((error) => {
    updateDownloading = false;
    log('[updater] download failed:', errorText(error));
    sendUpdate({ type: 'error', ok: false, available: false, error: errorText(error) });
  });
  return updateState;
}

function configureUpdater() {
  if (updaterConfigured) return;
  updaterConfigured = true;
  if (!canAutoUpdate()) return;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = {
    info: (...args) => log('[updater]', ...args),
    warn: (...args) => log('[updater]', ...args),
    error: (...args) => log('[updater]', ...args),
    debug: () => {},
  };

  autoUpdater.on('checking-for-update', () => {
    sendUpdate({ type: 'checking', ok: true, available: false, error: null });
  });
  autoUpdater.on('update-available', (info) => {
    pendingUpdateVersion = String(info && info.version ? info.version : '');
    updateDownloaded = false;
    updateDownloading = false;
    sendUpdate({
      type: 'available',
      ok: true,
      available: true,
      version: pendingUpdateVersion,
      percent: 0,
      error: null,
    });
    if (settings.autoUpdate) startUpdateDownload();
  });
  autoUpdater.on('update-not-available', () => {
    pendingUpdateVersion = '';
    sendUpdate({ type: 'latest', ok: true, available: false, version: app.getVersion(), error: null });
  });
  autoUpdater.on('download-progress', (progress) => {
    sendUpdate({
      type: 'progress',
      ok: true,
      available: true,
      version: pendingUpdateVersion,
      percent: Number(progress && progress.percent) || 0,
      error: null,
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    updateDownloading = false;
    updateDownloaded = true;
    pendingUpdateVersion = String(info && info.version ? info.version : pendingUpdateVersion);
    sendUpdate({
      type: 'downloaded',
      ok: true,
      available: true,
      version: pendingUpdateVersion,
      percent: 100,
      error: null,
    });
    log(`[updater] ${pendingUpdateVersion} downloaded; it will install when Drag Client closes`);
  });
  autoUpdater.on('error', (error) => {
    updateDownloading = false;
    log('[updater]', errorText(error));
    sendUpdate({ type: 'error', ok: false, available: false, error: errorText(error) });
  });
}

/** Checks GitHub Releases for a newer launcher and downloads it when automatic updates are on. */
async function checkForUpdates() {
  configureUpdater();
  if (!canAutoUpdate()) {
    const message = !app.isPackaged
      ? 'Updates are checked in the installed launcher.'
      : 'Automatic updates are not available in the portable build. Download the latest setup from GitHub Releases.';
    return sendUpdate({ type: 'unavailable', ok: false, available: false, error: message });
  }
  if (updateDownloaded || updateDownloading) return { ...updateState };

  try {
    const result = await autoUpdater.checkForUpdates();
    if (result && result.updateInfo && updateState.type === 'checking') {
      return sendUpdate({ type: 'latest', ok: true, available: false, version: result.updateInfo.version, error: null });
    }
    return { ...updateState };
  } catch (error) {
    log('[updater] check failed:', errorText(error));
    return sendUpdate({ type: 'error', ok: false, available: false, error: errorText(error) });
  }
}

async function installUpdate() {
  if (!updateDownloaded) throw new Error('No downloaded update is ready yet.');
  if (core.mods.gameRunning()) throw new Error('Close Minecraft before restarting to update.');
  log(`[updater] restarting to install ${pendingUpdateVersion}`);
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
  return { started: true, version: pendingUpdateVersion };
}

function startUpdateTimer() {
  if (updaterTimer || !settings.autoUpdate || !canAutoUpdate()) return;
  setTimeout(() => {
    if (settings.autoUpdate) checkForUpdates().catch(() => {});
  }, 6000).unref?.();
  updaterTimer = setInterval(() => {
    if (settings.autoUpdate) checkForUpdates().catch(() => {});
  }, UPDATE_INTERVAL_MS);
  updaterTimer.unref?.();
}

function stopUpdateTimer() {
  if (!updaterTimer) return;
  clearInterval(updaterTimer);
  updaterTimer = null;
}

function patchSettings(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return getSettings();
  const next = cleanSettings({ ...settings, ...patch });
  settings = next;
  saveSettings();
  if (settings.autoUpdate) startUpdateTimer();
  else stopUpdateTimer();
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

function uninstallerPath() {
  if (process.platform !== 'win32' || !app.isPackaged || isPortable()) return null;
  const directory = path.dirname(app.getPath('exe'));
  const candidates = [
    `Uninstall ${app.getName()}.exe`,
    'Uninstall Drag Client.exe',
  ];
  for (const name of candidates) {
    const candidate = path.join(directory, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function maintenanceInfo() {
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    portable: isPortable(),
    canUninstall: Boolean(uninstallerPath()),
    canReinstallLauncher: app.isPackaged && !isPortable(),
    gameRunning: core.mods.gameRunning(),
  };
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
  });
}

function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function fetchJson(url) {
  const response = await fetchWithTimeout(url, {
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': USER_AGENT,
    },
  }, 20000);
  if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}.`);
  return response.json();
}

async function fetchText(url) {
  const response = await fetchWithTimeout(url, {
    headers: { 'user-agent': USER_AGENT, accept: 'text/plain' },
  }, 20000);
  if (!response.ok) throw new Error(`The release checksum file answered HTTP ${response.status}.`);
  return response.text();
}

async function downloadFile(url, destination, onProgress) {
  const response = await fetchWithTimeout(url, {
    headers: { 'user-agent': USER_AGENT, accept: 'application/octet-stream' },
  }, 10 * 60 * 1000);
  if (!response.ok || !response.body) throw new Error(`The installer download answered HTTP ${response.status}.`);

  const total = Number(response.headers.get('content-length')) || 0;
  const reader = response.body.getReader();
  const output = fs.createWriteStream(destination);
  let received = 0;
  let lastPercent = -1;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      received += chunk.length;
      if (!output.write(chunk)) {
        await new Promise((resolve, reject) => {
          output.once('drain', resolve);
          output.once('error', reject);
        });
      }
      if (total && onProgress) {
        const percent = Math.min(99, Math.floor((received / total) * 100));
        if (percent !== lastPercent) {
          lastPercent = percent;
          onProgress(percent);
        }
      }
    }
    await new Promise((resolve, reject) => {
      output.end(resolve);
      output.once('error', reject);
    });
  } catch (error) {
    output.destroy();
    throw error;
  }

  if (total && received !== total) {
    throw new Error('The installer download was incomplete. Try again.');
  }
  if (onProgress) onProgress(100);
}

async function latestRelease() {
  try {
    return await fetchJson(GITHUB_LATEST_RELEASE);
  } catch (error) {
    // GitHub leaves prereleases out of /releases/latest. A manual reinstall may use one.
    const releases = await fetchJson(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=10`);
    const newest = Array.isArray(releases) ? releases.find((release) => release && !release.draft) : null;
    if (!newest) throw error;
    return newest;
  }
}

async function downloadLatestInstaller(onProgress) {
  if (!app.isPackaged) throw new Error('Reinstalling the launcher is only available in the installed build.');
  if (isPortable()) throw new Error('Use the portable exe or download the latest setup from GitHub Releases.');

  const release = await latestRelease();
  const setupAsset = core.releases.installerAsset(release);
  const checksums = core.releases.checksumsAsset(release);
  if (!setupAsset || !setupAsset.browser_download_url) {
    throw new Error('The latest GitHub release does not contain a launcher installer yet.');
  }
  if (!checksums || !checksums.browser_download_url) {
    throw new Error('The latest GitHub release does not contain SHA256SUMS.txt, so the installer cannot be verified.');
  }

  const sums = core.releases.parseChecksums(await fetchText(checksums.browser_download_url));
  const expected = sums.get(path.basename(setupAsset.name));
  if (!expected) throw new Error(`SHA256SUMS.txt has no entry for ${setupAsset.name}.`);

  const directory = path.join(app.getPath('temp'), 'dragclient-installers');
  fs.mkdirSync(directory, { recursive: true });
  const destination = path.join(directory, path.basename(setupAsset.name));

  if (fs.existsSync(destination) && (await sha256File(destination)) === expected) {
    if (onProgress) onProgress(100);
    return { path: destination, version: release.tag_name || release.name || '', name: setupAsset.name };
  }

  const partial = `${destination}.part`;
  try {
    await downloadFile(setupAsset.browser_download_url, partial, onProgress);
    const actual = await sha256File(partial);
    if (actual !== expected) throw new Error('The downloaded installer failed its checksum check.');
    fs.renameSync(partial, destination);
  } catch (error) {
    try { fs.rmSync(partial, { force: true }); } catch (_) { /* best effort */ }
    throw error;
  }

  return { path: destination, version: release.tag_name || release.name || '', name: setupAsset.name };
}

async function reinstallMod() {
  const jar = defaultJar();
  if (!jar) throw new Error('The bundled Drag Client jar is missing. Reinstall the launcher.');
  const result = await core.mods.reinstall(jar);
  log(`[maintenance] Reinstalled the Drag Client jar at ${result.path}`);
  return { ok: true, ...result };
}

async function reinstallLauncher() {
  if (core.mods.gameRunning()) throw new Error('Close Minecraft before reinstalling the launcher.');

  send('drag:maintenance', {
    action: 'reinstall-launcher',
    state: 'downloading',
    percent: 0,
    text: 'Looking up the latest installer',
  });
  const installer = await downloadLatestInstaller((percent) => {
    send('drag:maintenance', {
      action: 'reinstall-launcher',
      state: 'downloading',
      percent,
      text: percent >= 100 ? 'Installer ready' : 'Downloading the launcher installer',
    });
  });

  log(`[maintenance] Starting launcher installer ${installer.path}`);
  send('drag:maintenance', {
    action: 'reinstall-launcher',
    state: 'launching',
    percent: 100,
    text: 'Starting the installer',
  });
  const child = spawn(installer.path, [], { detached: true, stdio: 'ignore' });
  child.on('error', (error) => log('[maintenance] Installer failed to start:', errorText(error)));
  child.unref();
  setTimeout(() => app.quit(), 800).unref?.();
  return { ok: true, version: installer.version, path: installer.path };
}

async function uninstall(options) {
  const uninstaller = uninstallerPath();
  if (!uninstaller) {
    throw new Error('Uninstall is only available in the installed launcher. Delete the portable exe by hand.');
  }
  if (core.mods.gameRunning()) throw new Error('Close Minecraft before uninstalling Drag Client.');

  const opts = options && typeof options === 'object' ? options : {};
  if (opts.removeMod !== false) {
    const result = core.mods.remove();
    log(`[maintenance] Removed ${result.removed.length} Drag Client jar(s) from ${result.dir}`);
  }
  deleteDataOnExit = Boolean(opts.removeData);

  send('drag:maintenance', {
    action: 'uninstall',
    state: 'launching',
    percent: 100,
    text: 'Starting the uninstaller',
  });
  log(`[maintenance] Starting uninstaller ${uninstaller}`);
  const child = spawn(uninstaller, [], { detached: true, stdio: 'ignore' });
  child.on('error', (error) => log('[maintenance] Uninstaller failed to start:', errorText(error)));
  child.unref();
  setTimeout(() => app.quit(), 800).unref?.();
  return { started: true };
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
  const appId = settings.msAppId || BUNDLED_MS_APP_ID || undefined;
  const flow = await core.auth.microsoftStart({ appId });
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
      else {
        let message = error && error.message ? error.message : 'Microsoft sign-in failed.';
        if (!settings.msAppId && BUNDLED_MS_APP_ID && (!error || error.code !== 'UNKNOWN')) {
          message += ' If the bundled sign-in app does not work, paste your own Microsoft app ID in Settings and try again.';
        }
        send('drag:auth', { error: message });
      }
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

function deletePrivateDataOnExit() {
  if (!deleteDataOnExit) return;
  deleteDataOnExit = false;
  try {
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    log('[maintenance] Removed launcher data');
  } catch (error) {
    log('[maintenance] Could not remove launcher data:', errorText(error));
  }
  try {
    fs.rmSync(path.join(app.getPath('temp'), 'dragclient-installers'), { recursive: true, force: true });
  } catch (_) { /* cached installers are optional */ }
}

function state() {
  return {
    version: core.VERSION,
    launcherVersion: app.getVersion(),
    status: { ...status },
    accounts: core.accounts.list(),
    settings: getSettings(),
    bundledMicrosoftSignIn: Boolean(BUNDLED_MS_APP_ID),
    setup: setup(),
    update: { ...updateState },
    maintenance: maintenanceInfo(),
  };
}

function register(getWindowFn) {
  getWindow = getWindowFn;
  configureUpdater();
  app.once('will-quit', deletePrivateDataOnExit);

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
  ipcMain.handle('drag:mods-external-list', () => core.mods.external.list());
  ipcMain.handle('drag:mods-external-install', (_event, id) => core.mods.external.install(String(id)));
  ipcMain.handle('drag:mods-external-remove', (_event, id) => core.mods.external.remove(String(id)));
  ipcMain.handle('drag:mods-external-safe-mode-get', () => core.mods.external.safeMode.get());
  ipcMain.handle('drag:mods-external-safe-mode-set', (_event, enabled) => core.mods.external.safeMode.set(Boolean(enabled)));

  ipcMain.handle('drag:cosmetics-list', () => core.cosmetics.list());
  ipcMain.handle('drag:cosmetics-equip', (_event, id, equipped) => core.cosmetics.equip(String(id), equipped));

  ipcMain.handle('drag:folder', () => dataDir);
  ipcMain.handle('drag:update-check', () => checkForUpdates());
  ipcMain.handle('drag:update-install', () => installUpdate());

  ipcMain.handle('drag:maintenance', () => maintenanceInfo());
  ipcMain.handle('drag:maintenance-reinstall-mod', () => reinstallMod());
  ipcMain.handle('drag:maintenance-reinstall-launcher', () => reinstallLauncher());
  ipcMain.handle('drag:maintenance-uninstall', (_event, options) => uninstall(options));

  startUpdateTimer();
}

module.exports = {
  init,
  register,
  state,
  play,
  onStatus,
  checkForUpdates,
  installUpdate,
  maintenanceInfo,
  log,
  folder: () => dataDir,
  isReady: () => ready,
};
