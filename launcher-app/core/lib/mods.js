'use strict';

const fs = require('fs');
const path = require('path');

const util = require('./util');
const stateModule = require('./state');
const { CoreError } = require('./errors');

const STALE_PATTERN = /^dragclient-.*\.jar$/i;
const CATALOG_FILE = path.join(__dirname, '..', 'data', 'modules.json');
const GAME_RUNNING_MESSAGE = 'Close Minecraft before you change mods.';

let catalogCache = null;

/**
 * Copies a Drag Client jar into the 1.8.9 mods folder. Existing copies are
 * compared by SHA-256, stale dragclient-*.jar files are removed, and the copy
 * is atomic so the game never sees a half-written mod.
 */
async function sync(jarPath) {
  if (!jarPath) throw new CoreError('UNKNOWN', 'No Drag Client jar was selected. Choose a jar in Settings first.');
  const source = path.resolve(String(jarPath));
  if (!util.exists(source)) throw new CoreError('UNKNOWN', `The Drag Client jar was not found at "${source}".`);

  const p = stateModule.paths();
  const modsDir = p.mods;
  util.mkdirp(modsDir);

  const base = path.basename(source);
  const destName = STALE_PATTERN.test(base) ? base : 'dragclient-1.8.9.jar';
  const dest = path.join(modsDir, destName);
  const hash = await util.sha256File(source);

  let changed = false;
  if (!util.exists(dest) || (await util.sha256File(dest)) !== hash) {
    const temp = `${dest}.tmp`;
    await fs.promises.copyFile(source, temp);
    try {
      await fs.promises.rename(temp, dest);
    } catch (error) {
      await fs.promises.rm(temp, { force: true });
      throw new CoreError('UNKNOWN', 'The Drag Client jar could not be copied into the mods folder. Close the game and try again.', error);
    }
    changed = true;
  }

  // Remove old copies (including one the user renamed by hand) except the new jar.
  for (const entry of fs.readdirSync(modsDir)) {
    if (!STALE_PATTERN.test(entry)) continue;
    const full = path.join(modsDir, entry);
    if (path.resolve(full) === path.resolve(dest)) continue;
    try { fs.unlinkSync(full); } catch (_) { /* game may have it open */ }
  }

  return { path: dest, changed, sha256: hash };
}

/** Removes every Drag Client jar from the instance mods folder. */
function remove() {
  if (gameRunning()) throw new CoreError('UNKNOWN', GAME_RUNNING_MESSAGE);
  const modsDir = stateModule.paths().mods;
  const removed = [];
  if (!fs.existsSync(modsDir)) return { dir: modsDir, removed };

  for (const entry of fs.readdirSync(modsDir)) {
    if (!STALE_PATTERN.test(entry)) continue;
    const full = path.join(modsDir, entry);
    try {
      fs.unlinkSync(full);
      removed.push(entry);
    } catch (error) {
      throw new CoreError('UNKNOWN', `The Drag Client jar "${entry}" could not be removed. Close Minecraft and try again.`, error);
    }
  }
  return { dir: modsDir, removed };
}

/** Deletes the installed Drag Client jar and copies the bundled jar again. */
async function reinstall(jarPath) {
  if (gameRunning()) throw new CoreError('UNKNOWN', GAME_RUNNING_MESSAGE);
  if (!jarPath) throw new CoreError('UNKNOWN', 'No Drag Client jar was selected. Choose a jar in Settings first.');
  const source = path.resolve(String(jarPath));
  if (!util.exists(source)) throw new CoreError('UNKNOWN', `The Drag Client jar was not found at "${source}".`);
  remove();
  return sync(jarPath);
}

/** The generated module catalogue (see tools/generate-modules.js). */
function catalog() {
  if (catalogCache) return catalogCache;
  let data;
  try {
    data = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));
  } catch (error) {
    throw new CoreError('UNKNOWN', 'The module list is missing or damaged. Reinstall Drag Client.', error);
  }
  if (!data || !Array.isArray(data.modules) || !data.modules.length) {
    throw new CoreError('UNKNOWN', 'The module list is empty. Reinstall Drag Client.');
  }
  catalogCache = data;
  return data;
}

function profileName(name) {
  const text = String(name || '').trim();
  if (!text || text === '.' || text === '..' || /[\\/:*?"<>|]/.test(text)) {
    throw new CoreError('UNKNOWN', `Invalid profile name "${name}".`);
  }
  return text;
}

/** Active profile from client.json. Falls back to "default", like the game. */
function activeProfile() {
  const clientFile = path.join(stateModule.paths().clientData, 'client.json');
  const data = util.readJson(clientFile, null);
  if (!data || typeof data !== 'object') return 'default';
  try {
    return profileName(data.profile);
  } catch (_) {
    return 'default';
  }
}

function profileFile(name) {
  return path.join(stateModule.paths().clientData, 'profiles', `${profileName(name)}.json`);
}

/**
 * Reads the active profile for writing. A malformed file is moved aside instead
 * of losing the user's other modules and settings.
 */
function readProfileForWrite() {
  const name = activeProfile();
  const file = profileFile(name);
  let text = null;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error && error.code !== 'ENOENT') {
      throw new CoreError('UNKNOWN', `The profile "${name}" could not be read. Close the game and try again.`, error);
    }
  }
  if (text == null) return { name, file, data: { version: 1, modules: {} } };

  let data;
  try {
    data = JSON.parse(text);
  } catch (_) {
    data = null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    const backup = `${file}.corrupt-${Date.now()}`;
    try {
      fs.copyFileSync(file, backup);
    } catch (_) { /* backup is best effort */ }
    stateModule.log(`[core] Profile "${name}" was damaged. Saved a copy at ${backup} and started a new one.`);
    data = { version: 1, modules: {} };
  }
  if (!data.modules || typeof data.modules !== 'object' || Array.isArray(data.modules)) data.modules = {};
  return { name, file, data };
}

function gameRunning() {
  const child = stateModule.state.lastProcess;
  if (!child) return false;
  return child.exitCode === null && child.signalCode === null;
}

function publicEntry(module, profile) {
  const saved = profile.modules[module.id];
  const enabled = module.category === 'client' || !module.toggleable
    ? true
    : (saved && typeof saved.enabled === 'boolean' ? saved.enabled : Boolean(module.defaultEnabled));
  return {
    id: module.id,
    name: module.name,
    description: module.description,
    category: module.category,
    enabled,
  };
}

/** Reads the active profile without changing anything; bad files look empty. */
function readProfile() {
  const data = util.readJson(profileFile(activeProfile()), null);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { modules: {} };
  if (!data.modules || typeof data.modules !== 'object' || Array.isArray(data.modules)) data.modules = {};
  return data;
}

/** Modules and their saved on/off state, merged with the catalogue defaults. */
function list() {
  const entry = catalog();
  const profile = readProfile();
  return entry.modules.map((module) => publicEntry(module, profile));
}

/**
 * Turns one module on or off in the active profile. Every other module and every
 * other key in the profile is kept. Refuses while the game is running.
 */
function toggle(id, enabled) {
  if (typeof enabled !== 'boolean') {
    throw new CoreError('UNKNOWN', 'A module can only be switched on or off.');
  }
  if (gameRunning()) throw new CoreError('UNKNOWN', GAME_RUNNING_MESSAGE);

  const entry = catalog();
  const module = entry.modules.find((item) => item.id === String(id || ''));
  if (!module) throw new CoreError('UNKNOWN', `There is no module called "${id}".`);
  if (module.category === 'client' || !module.toggleable) {
    throw new CoreError('UNKNOWN', `"${module.name}" holds the client settings and cannot be turned off.`);
  }

  const profile = readProfileForWrite();
  const current = profile.data.modules[module.id];
  profile.data.modules[module.id] = {
    ...(current && typeof current === 'object' && !Array.isArray(current) ? current : {}),
    enabled,
  };
  try {
    util.writeJsonAtomic(profile.file, profile.data);
  } catch (error) {
    throw new CoreError('UNKNOWN', `The module could not be saved in profile "${profile.name}". Close the game and try again.`, error);
  }
  return list();
}

function _resetCatalog() {
  catalogCache = null;
}

module.exports = {
  sync,
  remove,
  reinstall,
  list,
  toggle,
  catalog,
  gameRunning,
  STALE_PATTERN,
  _resetCatalog,
};
