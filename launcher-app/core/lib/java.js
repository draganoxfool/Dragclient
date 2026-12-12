'use strict';

const fs = require('fs');
const path = require('path');

const http = require('./http');
const util = require('./util');
const { paths } = require('./state');
const { CoreError } = require('./errors');

const RUNTIME_INDEX = 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';

function noop() {}

function executableCandidates(root) {
  if (process.platform === 'win32') {
    return [path.join(root, 'bin', 'javaw.exe'), path.join(root, 'bin', 'java.exe')];
  }
  if (process.platform === 'darwin') {
    return [
      path.join(root, 'jre.bundle', 'Contents', 'Home', 'bin', 'java'),
      path.join(root, 'Contents', 'Home', 'bin', 'java'),
      path.join(root, 'bin', 'java'),
    ];
  }
  return [path.join(root, 'bin', 'java')];
}

function findExecutable(root) {
  for (const candidate of executableCandidates(root)) {
    if (util.exists(candidate)) return candidate;
  }
  return null;
}

function clearMarker(root) {
  try { fs.unlinkSync(path.join(root, '.dragclient-complete')); } catch (_) { /* ignore */ }
}

/**
 * Returns a Java 8 executable. An explicit `javaPath` wins; otherwise Mojang's
 * official `jre-legacy` runtime is downloaded into <dataDir>/runtime.
 */
async function ensureJava(options) {
  const opts = options || {};
  const report = typeof opts.onProgress === 'function' ? opts.onProgress : noop;

  if (opts.javaPath) {
    const candidate = path.resolve(opts.javaPath);
    if (util.exists(candidate)) return candidate;
    throw new CoreError('JAVA_MISSING', `Java was not found at "${candidate}". Fix the Java path in Settings, or clear it to let Drag Client download Java 8.`);
  }

  const p = paths();
  const component = opts.component || 'jre-legacy';
  const root = path.join(p.runtime, component);
  const marker = path.join(root, '.dragclient-complete');

  const existing = findExecutable(root);
  if (existing && util.exists(marker)) return existing;
  if (existing) clearMarker(root);

  try {
    report('java', 0, 'Downloading Java 8 for Minecraft 1.8.9');
    const all = await http.getJson(RUNTIME_INDEX);
    const platform = util.platformKey();
    const entries = all[platform] && all[platform][component];
    if (!Array.isArray(entries) || entries.length === 0) {
      throw new CoreError('JAVA_MISSING', `Mojang does not offer a Java 8 runtime for this system (${platform}). Install Java 8 and set its path in Settings.`);
    }

    const manifestInfo = entries[0].manifest;
    const manifestFile = path.join(root, '.dragclient-runtime.json');
    await http.download(manifestInfo.url, manifestFile, { sha1: manifestInfo.sha1, size: manifestInfo.size });
    const manifest = util.readJson(manifestFile, null);
    if (!manifest || !manifest.files) {
      throw new CoreError('JAVA_MISSING', 'Mojang\'s Java runtime manifest could not be read. Try again, or set a Java 8 path in Settings.');
    }

    util.mkdirp(root);
    const tasks = [];
    const links = [];
    const executables = [];
    for (const name of Object.keys(manifest.files)) {
      const entry = manifest.files[name];
      const dest = path.join(root, name);
      if (entry.type === 'directory') {
        util.mkdirp(dest);
      } else if (entry.type === 'file') {
        const raw = entry.downloads && entry.downloads.raw;
        if (!raw || !raw.url) continue;
        tasks.push({ url: raw.url, dest, sha1: raw.sha1, size: raw.size });
        if (entry.executable) executables.push(dest);
      } else if (entry.type === 'link' && process.platform !== 'win32') {
        links.push({ dest, target: entry.target });
      }
    }

    report('java', 5, `Downloading Java 8 (${tasks.length} files)`);
    await http.runPool(tasks, 8, (task) => http.download(task.url, task.dest, {
      sha1: task.sha1,
      size: task.size,
    }), (done, total) => {
      report('java', 5 + (done / total) * 90, `Java 8 ${done}/${total}`);
    });

    for (const link of links) {
      try {
        util.mkdirp(path.dirname(link.dest));
        if (!fs.existsSync(link.dest)) fs.symlinkSync(link.target, link.dest);
      } catch (_) {
        // Symlinks are an optimisation on macOS/Linux; files are present anyway.
      }
    }
    if (process.platform !== 'win32') {
      for (const file of executables) {
        try { fs.chmodSync(file, 0o755); } catch (_) { /* ignore */ }
      }
    }

    const exe = findExecutable(root);
    if (!exe) {
      throw new CoreError('JAVA_MISSING', 'Java 8 downloaded but its executable is missing. Delete the runtime folder and try again, or set a Java path in Settings.');
    }
    fs.writeFileSync(marker, `${component}\n`, 'utf8');
    report('java', 100, 'Java 8 ready');
    return exe;
  } catch (error) {
    if (error instanceof CoreError && error.code === 'JAVA_MISSING') throw error;
    const detail = error && error.message ? ` ${error.message}` : '';
    throw new CoreError('JAVA_MISSING', `Java 8 is required for Minecraft 1.8.9, but it could not be downloaded.${detail} Install Java 8 and set its path in Settings, or try again.`, error);
  }
}

module.exports = { RUNTIME_INDEX, ensureJava, findExecutable, executableCandidates };
