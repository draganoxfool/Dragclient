'use strict';

const path = require('path');

const http = require('./http');
const util = require('./util');
const zip = require('./zip');
const { paths } = require('./state');
const { CoreError } = require('./errors');

const META = 'https://meta.legacyfabric.net/v2/versions/loader';
const DEFAULT_LOADER = '0.18.3';
const MIN_LOADER_MAJOR = 0;
const MIN_LOADER_MINOR = 16;

function noop() {}

function versionAtLeast(version, major, minor) {
  const parts = String(version || '').split('.').map((part) => parseInt(part, 10) || 0);
  if (parts[0] !== major) return parts[0] > major;
  return parts[1] >= minor;
}

async function latestStableLoader() {
  const list = await http.getJson(`${META}/1.8.9`);
  const candidates = (Array.isArray(list) ? list : [])
    .map((entry) => entry && entry.loader)
    .filter((loader) => loader && loader.stable && versionAtLeast(loader.version, MIN_LOADER_MAJOR, MIN_LOADER_MINOR))
    .map((loader) => loader.version);
  return candidates.length ? candidates[0] : null;
}

async function fetchProfile(version, loaderVersion, report) {
  const p = paths();
  const cache = path.join(p.versions, `loader-${version}`, `profile-${loaderVersion}.json`);
  try {
    report('fabric', 10, `Reading Legacy Fabric ${loaderVersion}`);
    const profile = await http.getJson(`${META}/${version}/${loaderVersion}/profile/json`);
    util.writeJsonAtomic(cache, profile);
    return profile;
  } catch (error) {
    const cached = util.readJson(cache, null);
    if (cached && cached.mainClass) {
      report('fabric', 50, `Using the saved Legacy Fabric ${loaderVersion} profile`);
      return cached;
    }
    throw error;
  }
}

async function resolveProfile(version, report) {
  const p = paths();
  const cache = path.join(p.versions, `loader-${version}`, `profile-${DEFAULT_LOADER}.json`);
  const cached = util.readJson(cache, null);
  if (cached && cached.mainClass) {
    report('fabric', 10, `Using the saved Legacy Fabric ${DEFAULT_LOADER} profile`);
    return cached;
  }

  try {
    return await fetchProfile(version, DEFAULT_LOADER, report);
  } catch (firstError) {
    let latest = null;
    try { latest = await latestStableLoader(); } catch (_) { /* offline */ }
    if (latest && latest !== DEFAULT_LOADER) {
      try {
        return await fetchProfile(version, latest, report);
      } catch (_) { /* fall through */ }
    }
    throw firstError;
  }
}

/**
 * Fetches the official Legacy Fabric profile for 1.8.9, downloads its
 * libraries and unpacks the patched LWJGL natives over the vanilla ones.
 */
async function installLoader(version, onProgress) {
  const report = typeof onProgress === 'function' ? onProgress : noop;
  const p = paths();

  let profile;
  try {
    profile = await resolveProfile(version, report);
  } catch (error) {
    throw new CoreError('NETWORK', 'Could not download the Legacy Fabric loader profile. Check your connection and try again.', error);
  }
  if (!profile || !profile.mainClass) {
    throw new CoreError('UNKNOWN', 'The Legacy Fabric loader profile is incomplete. Try installing again.');
  }

  const libraries = [];
  const natives = [];
  const tasks = [];
  for (const lib of profile.libraries || []) {
    const repo = String(lib.url || 'https://maven.fabricmc.net/');
    const base = repo.endsWith('/') ? repo : `${repo}/`;

    if (lib.natives) {
      const classifier = lib.natives[util.osName()];
      if (!classifier) continue;
      const resolved = String(classifier).replace('${arch}', process.arch === 'ia32' ? '32' : '64');
      const relative = util.mavenPath(`${lib.name}:${resolved}`);
      const dest = path.join(p.libraries, relative);
      natives.push({
        file: dest,
        exclude: (lib.extract && lib.extract.exclude) || ['META-INF/'],
      });
      tasks.push({ url: base + relative, dest, sha1: lib.sha1 || null, size: lib.size || 0 });
      continue;
    }

    const relative = util.mavenPath(lib.name);
    const dest = path.join(p.libraries, relative);
    libraries.push(dest);
    tasks.push({ url: base + relative, dest, sha1: lib.sha1 || null, size: lib.size || 0 });
  }

  if (tasks.length) {
    report('fabric', 20, `Downloading Legacy Fabric ${profile.id || ''}`.trim());
    await http.runPool(tasks, 6, (task) => http.download(task.url, task.dest, {
      sha1: task.sha1,
      size: task.size,
    }), (done, total) => {
      report('fabric', 20 + (done / total) * 70, `Legacy Fabric ${done}/${total}`);
    });
  }

  const nativesDir = path.join(p.versions, version, 'natives');
  for (const native of natives) {
    try {
      zip.extractZipFile(native.file, nativesDir, { exclude: native.exclude });
    } catch (error) {
      throw new CoreError('UNKNOWN', `A Legacy Fabric native library could not be unpacked (${path.basename(native.file)}). Delete the libraries folder and try again.`, error);
    }
  }

  const args = profile.arguments || {};
  report('fabric', 100, 'Legacy Fabric ready');
  const id = profile.id || `fabric-loader-${DEFAULT_LOADER}-${version}`;
  return {
    id,
    loaderVersion: id.replace(/^fabric-loader-/, '').replace(new RegExp(`-${version}$`), ''),
    mainClass: profile.mainClass,
    libraries,
    nativesDir,
    jvmArgs: Array.isArray(args.jvm) ? args.jvm : [],
    gameArgs: Array.isArray(args.game) ? args.game : [],
  };
}

module.exports = {
  META,
  DEFAULT_LOADER,
  installLoader,
  fetchProfile,
  latestStableLoader,
  versionAtLeast,
};
