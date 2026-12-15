'use strict';

/**
 * Optional third-party performance mods for Minecraft 1.8.9 / Legacy Fabric.
 *
 * Nothing is bundled with the launcher: each jar is downloaded from its official
 * Modrinth file URL on an explicit user action, verified against a pinned
 * SHA-1 + size from `data/external-mods.json`, cached, then copied into the
 * instance mods folder. Cached jars make installs work offline after the first
 * download.
 *
 * Only files whose name matches a catalogue entry are ever touched. Jars the
 * player added by hand are never moved, renamed or deleted.
 */

const fs = require('fs');
const path = require('path');

const util = require('./util');
const http = require('./http');
const stateModule = require('./state');
const { CoreError } = require('./errors');

const CATALOG_FILE = path.join(__dirname, '..', 'data', 'external-mods.json');
const GAME_RUNNING_MESSAGE = 'Close Minecraft before you change mods.';
const CDN = 'https://cdn.modrinth.com/data';

let catalogCache = null;

function catalog() {
  if (catalogCache) return catalogCache;
  let data;
  try {
    data = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));
  } catch (error) {
    throw new CoreError('UNKNOWN', 'The optional mod list is missing or damaged. Reinstall Drag Client.', error);
  }
  if (!data || !Array.isArray(data.mods) || !data.mods.length) {
    throw new CoreError('UNKNOWN', 'The optional mod list is empty. Reinstall Drag Client.');
  }
  catalogCache = data;
  return data;
}

function cacheDir() {
  return path.join(stateModule.paths().dataDir, 'cache', 'mods', catalog().gameVersion);
}

function disabledDir() {
  return path.join(stateModule.paths().instance, 'mods-disabled');
}

function recordFile() {
  return path.join(stateModule.paths().dataDir, 'safe-mode.json');
}

function downloadUrl(mod) {
  if (mod.downloadPage) return mod.downloadPage;
  return `${CDN}/${mod.projectId}/versions/${mod.versionId}/${mod.file}`;
}

/** Turns a catalogue download page into the direct jar URL. */
async function resolveDownloadUrl(mod, opts) {
  const pageUrl = downloadUrl(mod);
  if (!mod.downloadPage) return pageUrl;
  const response = await http.request(pageUrl, {
    headers: { Referer: 'https://optifine.net/downloads' },
    fetch: opts.fetch,
  });
  if (response.status !== 200) {
    throw new CoreError('NETWORK', `${mod.name} download page could not be loaded (HTTP ${response.status}).`);
  }
  const html = await response.text();
  const match = html.match(/href=['"](?:https?:\/\/optifine\.net\/)?(downloadx\?[^'"]+)['"]/i);
  if (!match) {
    throw new CoreError('NETWORK', `${mod.name} download link was not found on its page.`);
  }
  return new URL(match[1], pageUrl).toString();
}

function gameRunning() {
  const child = stateModule.state.lastProcess;
  if (!child) return false;
  return child.exitCode === null && child.signalCode === null;
}

function assertNotRunning() {
  if (gameRunning()) throw new CoreError('UNKNOWN', GAME_RUNNING_MESSAGE);
}

function find(id) {
  const key = String(id == null ? '' : id);
  const mod = catalog().mods.find((entry) => entry.id === key);
  if (!mod) throw new CoreError('UNKNOWN', `There is no optional mod called "${key}".`);
  return mod;
}

function modsPath(mod) {
  return path.join(stateModule.paths().mods, mod.file);
}

/** True when `file` exists and matches the pinned size and SHA-1. */
async function verified(file, mod) {
  if (!util.exists(file)) return false;
  if (util.sizeOf(file) !== Number(mod.size)) return false;
  try {
    return (await util.sha1File(file)) === String(mod.sha1).toLowerCase();
  } catch (_) {
    return false;
  }
}

async function copyAtomic(source, dest) {
  util.mkdirp(path.dirname(dest));
  const temp = `${dest}.tmp`;
  await fs.promises.copyFile(source, temp);
  try {
    await fs.promises.rename(temp, dest);
  } catch (error) {
    // Windows refuses to replace an open file; try once more after unlinking.
    try {
      await fs.promises.rm(dest, { force: true });
      await fs.promises.rename(temp, dest);
    } catch (second) {
      await fs.promises.rm(temp, { force: true });
      throw new CoreError('UNKNOWN', 'The mod could not be copied into the mods folder. Close the game and try again.', second);
    }
  }
}

/** The catalogue merged with what is actually on disk. Read-only. */
function list() {
  const data = catalog();
  const p = stateModule.paths();
  const safe = readSettings().safeMode === true;
  return data.mods.map((mod) => {
    const dest = path.join(p.mods, mod.file);
    const cached = path.join(cacheDir(), mod.file);
    const installed = util.exists(dest);
    return {
      id: mod.id,
      name: mod.name,
      version: mod.version,
      description: mod.description,
      authors: mod.authors || [],
      license: mod.license,
      licenseUrl: mod.licenseUrl,
      source: mod.source,
      project: mod.project,
      file: mod.file,
      size: mod.size,
      requiresRestart: mod.requiresRestart !== false,
      requires: Array.isArray(mod.requires) ? mod.requires.slice() : [],
      installed,
      enabled: installed,
      cached: util.exists(cached),
    };
  }).map((entry) => Object.assign(entry, { safeMode: safe }));
}

/**
 * Downloads (or reuses a cached copy) and installs one catalogue mod.
 * `options.fetch` exists for tests; production uses global fetch.
 */
async function install(id, options) {
  const opts = options || {};
  assertNotRunning();
  const mod = find(id);

  const dependencies = [];
  for (const dependency of Array.isArray(mod.requires) ? mod.requires : []) {
    dependencies.push(await install(dependency, opts));
  }

  const dest = modsPath(mod);
  if (await verified(dest, mod)) {
    return { id: mod.id, installed: true, changed: false, fromCache: true, dependencies };
  }

  const cache = path.join(cacheDir(), mod.file);
  const fromCache = await verified(cache, mod);
  if (!fromCache) {
    util.mkdirp(cacheDir());
    stateModule.log(`[core] Downloading optional mod ${mod.name} ${mod.version}`);
    try {
      const url = await resolveDownloadUrl(mod, opts);
      await http.download(url, cache, {
        sha1: mod.sha1,
        size: mod.size,
        fetch: opts.fetch,
      });
    } catch (error) {
      throw error instanceof CoreError
        ? error
        : new CoreError('NETWORK', `${mod.name} could not be downloaded. Check your internet connection and try again.`, error);
    }
    if (!(await verified(cache, mod))) {
      throw new CoreError('HASH_MISMATCH', `${mod.name} did not match its pinned checksum. The download was discarded.`);
    }
  }

  await copyAtomic(cache, dest);
  return { id: mod.id, installed: true, changed: true, fromCache, dependencies };
}

/** Removes one catalogue jar. Also clears a safe-mode copy, if present. */
function remove(id) {
  assertNotRunning();
  const mod = find(id);
  const targets = [modsPath(mod), path.join(disabledDir(), mod.file)];
  let changed = false;
  for (const target of targets) {
    if (!util.exists(target)) continue;
    try {
      fs.unlinkSync(target);
      changed = true;
    } catch (error) {
      throw new CoreError('UNKNOWN', `${mod.name} could not be removed. Close the game and try again.`, error);
    }
  }
  forgetMoved([mod.file]);
  return { id: mod.id, installed: false, changed };
}

async function setEnabled(id, enabled) {
  if (typeof enabled !== 'boolean') {
    throw new CoreError('UNKNOWN', 'An optional mod can only be switched on or off.');
  }
  return enabled ? install(id) : remove(id);
}

function readSettings() {
  const data = util.readJson(stateModule.paths().launcherConfig, null);
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

function writeSettings(patch) {
  const data = readSettings();
  Object.assign(data, patch);
  try {
    util.writeJsonAtomic(stateModule.paths().launcherConfig, data);
  } catch (error) {
    throw new CoreError('UNKNOWN', 'The launcher settings could not be saved.', error);
  }
  return data;
}

const safeMode = {
  get() {
    return readSettings().safeMode === true;
  },
  set(enabled) {
    if (typeof enabled !== 'boolean') {
      throw new CoreError('UNKNOWN', 'Safe mode can only be switched on or off.');
    }
    assertNotRunning();
    writeSettings({ safeMode: enabled });
    if (!enabled) restore();
    return enabled;
  },
  enabled: () => readSettings().safeMode === true,
};

function readRecord() {
  const data = util.readJson(recordFile(), null);
  if (!data || !Array.isArray(data.moved)) return [];
  return data.moved.filter((name) => typeof name === 'string' && path.basename(name) === name);
}

function writeRecord(moved) {
  if (!moved.length) {
    try { fs.rmSync(recordFile(), { force: true }); } catch (_) { /* ignore */ }
    return;
  }
  util.writeJsonAtomic(recordFile(), { moved });
}

function forgetMoved(files) {
  const moved = readRecord();
  if (!moved.length) return;
  const next = moved.filter((name) => !files.includes(name));
  if (next.length !== moved.length) writeRecord(next);
}

/**
 * Called right before the game starts. In safe mode, catalogue jars are moved
 * to `mods-disabled/` so the client launches with none of them. Anything moved
 * by an earlier crashed session is restored first.
 */
function prepareLaunch() {
  restore();
  if (!safeMode.get()) return { safeMode: false, moved: [] };

  const mods = stateModule.paths().mods;
  const disabled = disabledDir();
  util.mkdirp(disabled);
  const moved = [];
  for (const mod of catalog().mods) {
    const from = path.join(mods, mod.file);
    if (!util.exists(from)) continue;
    try {
      fs.renameSync(from, path.join(disabled, mod.file));
      moved.push(mod.file);
    } catch (error) {
      throw new CoreError('UNKNOWN', `${mod.name} could not be moved aside for safe mode. Close the game and try again.`, error);
    }
  }
  writeRecord(moved);
  if (moved.length) stateModule.log(`[core] Safe mode: moved ${moved.length} optional mod(s) to ${disabled}`);
  return { safeMode: true, moved };
}

/** Puts safe-mode jars back. Missing files are skipped, never recreated. */
function restore() {
  const moved = readRecord();
  if (!moved.length) return { restored: [] };

  const mods = stateModule.paths().mods;
  const disabled = disabledDir();
  const restored = [];
  for (const name of moved) {
    const from = path.join(disabled, name);
    const to = path.join(mods, name);
    if (!util.exists(from)) continue;
    if (util.exists(to)) continue;
    try {
      util.mkdirp(mods);
      fs.renameSync(from, to);
      restored.push(name);
    } catch (_) {
      // Keep the record so a later launch can retry.
      continue;
    }
  }
  const left = moved.filter((name) => !restored.includes(name) && util.exists(path.join(disabled, name)));
  writeRecord(left);
  if (restored.length) stateModule.log(`[core] Safe mode: restored ${restored.length} optional mod(s)`);
  return { restored };
}

function _setCatalog(data) {
  catalogCache = data;
}

function _resetCatalog() {
  catalogCache = null;
}

module.exports = {
  list,
  install,
  remove,
  setEnabled,
  safeMode,
  prepareLaunch,
  restore,
  catalog,
  downloadUrl,
  _setCatalog,
  _resetCatalog,
};
