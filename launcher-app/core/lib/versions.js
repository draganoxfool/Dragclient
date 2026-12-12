'use strict';

const fs = require('fs');
const path = require('path');

const http = require('./http');
const util = require('./util');
const zip = require('./zip');
const { paths } = require('./state');
const { CoreError } = require('./errors');

const VERSION_MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const RESOURCES = 'https://resources.download.minecraft.net/';

function noop() {}

function ruleMatches(rule, features) {
  if (rule.os) {
    if (rule.os.name && rule.os.name !== util.osName()) return false;
    if (rule.os.arch) {
      const actual = util.archName();
      const wanted = String(rule.os.arch);
      const matches = wanted === 'x86'
        ? actual === 'x86' || process.arch === 'ia32'
        : actual === wanted;
      if (!matches) return false;
    }
    if (rule.os.version) {
      try {
        if (!new RegExp(rule.os.version).test(util.osVersion())) return false;
      } catch (_) {
        return false;
      }
    }
  }
  if (rule.features) {
    for (const key of Object.keys(rule.features)) {
      const have = Boolean(features && features[key]);
      if (have !== Boolean(rule.features[key])) return false;
    }
  }
  return true;
}

/** Evaluates Mojang's allow/disallow rule lists. */
function allowed(rules, features) {
  if (!Array.isArray(rules) || rules.length === 0) return true;
  let result = false;
  for (const rule of rules) {
    if (ruleMatches(rule, features)) result = rule.action === 'allow';
  }
  return result;
}

function nativeClassifier(lib) {
  const natives = lib.natives;
  if (!natives) return null;
  const value = natives[util.osName()];
  if (!value) return null;
  return String(value).replace('${arch}', process.arch === 'ia32' ? '32' : '64');
}

async function versionJson(id, report, options) {
  const opts = options || {};
  const p = paths();
  const cache = path.join(p.versions, id, `${id}.json`);
  const cached = util.readJson(cache, null);
  if (cached && cached.id === id) {
    report('manifest', 100, `Using the saved ${id} version file`);
    return cached;
  }

  report('manifest', 5, 'Reading the Minecraft version list');
  const manifest = await http.getJson(VERSION_MANIFEST);
  const entry = (manifest.versions || []).find((version) => version.id === id);
  if (!entry) throw new CoreError('UNKNOWN', `Minecraft ${id} is not in Mojang's version list.`);

  report('manifest', 40, `Downloading the ${id} version file`);
  await http.download(entry.url, cache, { sha1: entry.sha1, size: entry.size });
  const json = util.readJson(cache, null);
  if (!json || json.id !== id) {
    throw new CoreError('UNKNOWN', `Mojang's ${id} version file could not be read. Try again.`);
  }
  report('manifest', 100, `${id} version file ready`);
  return json;
}

/**
 * Installs the vanilla client: version JSON, client jar, rule-filtered
 * libraries, natives (with extract.exclude), log config and assets.
 */
async function installVanilla(id, onProgress, options) {
  const report = typeof onProgress === 'function' ? onProgress : noop;
  const opts = options || {};
  const p = paths();
  const json = await versionJson(id, report, opts);

  const versionDir = path.join(p.versions, id);
  util.mkdirp(versionDir);

  const client = (json.downloads && json.downloads.client) || null;
  if (!client || !client.url) throw new CoreError('UNKNOWN', `Mojang's ${id} file has no client download.`);
  const clientJar = path.join(versionDir, `${id}.jar`);
  report('client', 0, 'Downloading the Minecraft client');
  await http.download(client.url, clientJar, { sha1: client.sha1, size: client.size });
  report('client', 100, 'Minecraft client ready');

  // ---------------------------------------------------------------- libraries
  const classpath = [];
  const nativeJars = [];
  const downloads = [];
  let libraryCount = 0;

  for (const lib of json.libraries || []) {
    if (!allowed(lib.rules, { has_custom_resolution: false })) continue;
    libraryCount += 1;
    const native = nativeClassifier(lib);
    if (native) {
      const classifier = lib.downloads && lib.downloads.classifiers && lib.downloads.classifiers[native];
      if (classifier && classifier.url) {
        const dest = path.join(p.libraries, classifier.path || util.mavenPath(`${lib.name}:${native}`));
        nativeJars.push({
          file: dest,
          exclude: (lib.extract && lib.extract.exclude) || ['META-INF/'],
        });
        downloads.push({ url: classifier.url, dest, sha1: classifier.sha1, size: classifier.size });
      }
    }
    const artifact = lib.downloads && lib.downloads.artifact;
    if (artifact && artifact.url) {
      const dest = path.join(p.libraries, artifact.path || util.mavenPath(lib.name));
      classpath.push(dest);
      downloads.push({ url: artifact.url, dest, sha1: artifact.sha1, size: artifact.size });
    }
  }

  if (downloads.length) {
    report('libraries', 0, `Downloading ${libraryCount} libraries`);
    await http.runPool(downloads, 8, (item) => http.download(item.url, item.dest, {
      sha1: item.sha1,
      size: item.size,
    }), (done, total) => {
      report('libraries', (done / total) * 100, `Libraries ${done}/${total}`);
    });
    report('libraries', 100, 'Libraries ready');
  } else {
    report('libraries', 100, 'No libraries to download');
  }

  // ------------------------------------------------------------------- logging
  let loggingArg = null;
  const logging = json.logging && json.logging.client;
  if (logging && logging.file && logging.file.url) {
    const dest = path.join(p.assets, 'log_configs', logging.file.id || 'client.xml');
    await http.download(logging.file.url, dest, { sha1: logging.file.sha1, size: logging.file.size });
    loggingArg = String(logging.argument || '-Dlog4j.configurationFile=${path}').replace('${path}', dest);
  }

  // -------------------------------------------------------------------- assets
  const assetIndex = json.assetIndex || json.assets;
  const indexId = (assetIndex && assetIndex.id) || id;
  let assetsRoot = p.assets;
  let virtualAssets = false;

  if (assetIndex && assetIndex.url) {
    const indexFile = path.join(p.assets, 'indexes', `${indexId}.json`);
    report('assets', 0, 'Downloading the asset index');
    await http.download(assetIndex.url, indexFile, { sha1: assetIndex.sha1, size: assetIndex.size });
    const index = util.readJson(indexFile, null);
    if (!index || !index.objects) throw new CoreError('NETWORK', 'Minecraft\'s asset index could not be read. Try again.');
    virtualAssets = Boolean(index.virtual || index.map_to_resources);
    const virtualDir = path.join(p.assets, 'virtual', indexId);
    if (virtualAssets) assetsRoot = virtualDir;

    const byHash = new Map();
    const objectEntries = Object.keys(index.objects);
    for (const name of objectEntries) {
      const object = index.objects[name];
      if (!object || !object.hash) continue;
      const hash = String(object.hash);
      let entry = byHash.get(hash);
      if (!entry) {
        entry = {
          hash,
          size: Number(object.size) || 0,
          dest: path.join(p.assets, 'objects', hash.slice(0, 2), hash),
          names: [],
        };
        byHash.set(hash, entry);
      }
      entry.names.push(name);
    }

    const unique = Array.from(byHash.values());
    report('assets', 0, `Downloading ${objectEntries.length} assets`);
    await http.runPool(unique, opts.assetConcurrency || 16, async (entry) => {
      await http.download(`${RESOURCES}${entry.hash.slice(0, 2)}/${entry.hash}`, entry.dest, {
        sha1: entry.hash,
        size: entry.size,
      });
      if (virtualAssets) {
        for (const name of entry.names) {
          const target = path.join(virtualDir, name);
          const size = util.sizeOf(target);
          if (size !== entry.size) {
            util.mkdirp(path.dirname(target));
            fs.copyFileSync(entry.dest, target);
          }
        }
      }
    }, (done, total) => {
      report('assets', (done / total) * 100, `Assets ${done}/${total}`);
    });
    report('assets', 100, 'Assets ready');
  } else {
    report('assets', 100, 'This version has no assets');
  }

  // ------------------------------------------------------------------- natives
  const nativesDir = path.join(versionDir, 'natives');
  util.deleteTree(nativesDir);
  util.mkdirp(nativesDir);
  for (const native of nativeJars) {
    try {
      zip.extractZipFile(native.file, nativesDir, { exclude: native.exclude });
    } catch (error) {
      throw new CoreError('UNKNOWN', `A Minecraft native library could not be unpacked (${path.basename(native.file)}). Delete the libraries folder and try again.`, error);
    }
  }
  if (nativeJars.length === 0) util.mkdirp(nativesDir);

  return {
    id,
    json,
    clientJar,
    classpath,
    nativesDir,
    loggingArg,
    assetIndex: indexId,
    assetsRoot,
    virtualAssets,
  };
}

module.exports = {
  VERSION_MANIFEST,
  RESOURCES,
  allowed,
  ruleMatches,
  nativeClassifier,
  versionJson,
  installVanilla,
};
