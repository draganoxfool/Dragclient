'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hex(buffer) {
  return Buffer.from(buffer).toString('hex');
}

function sha1File(file) {
  return hashFile(file, 'sha1');
}

function sha256File(file) {
  return hashFile(file, 'sha256');
}

function hashFile(file, algorithm) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash(algorithm);
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function sha1Buffer(buffer) {
  return crypto.createHash('sha1').update(buffer).digest('hex');
}

function exists(file) {
  try {
    return fs.statSync(file).isFile();
  } catch (_) {
    return false;
  }
}

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch (_) {
    return false;
  }
}

function sizeOf(file) {
  try {
    return fs.statSync(file).size;
  } catch (_) {
    return -1;
  }
}

function mkdirp(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function writeJsonAtomic(file, value) {
  mkdirp(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

function deleteTree(target) {
  let stat;
  try {
    stat = fs.lstatSync(target);
  } catch (_) {
    return;
  }
  if (stat.isDirectory() && !stat.isSymbolicLink()) {
    for (const entry of fs.readdirSync(target)) deleteTree(path.join(target, entry));
    try { fs.rmdirSync(target); } catch (_) { /* already gone */ }
  } else {
    try { fs.unlinkSync(target); } catch (_) { /* already gone */ }
  }
}

function osName() {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'osx';
  return 'linux';
}

function osVersion() {
  try {
    return require('os').release();
  } catch (_) {
    return '';
  }
}

/** Normalises Node's arches to the values Mojang's rules use. */
function archName() {
  if (process.arch === 'ia32') return 'x86';
  if (process.arch === 'x64') return 'x86_64';
  if (process.arch === 'arm64') return 'arm64';
  return process.arch;
}

function platformKey() {
  const os = osName();
  const arch = process.arch;
  const arm = arch === 'arm64' || arch === 'arm';
  if (os === 'windows') return arm ? 'windows-arm64' : arch === 'ia32' ? 'windows-x86' : 'windows-x64';
  if (os === 'osx') return arm ? 'mac-os-arm64' : 'mac-os';
  return arch === 'ia32' ? 'linux-i386' : 'linux';
}

/** `group:artifact:version[:classifier]` -> relative Maven path. */
function mavenPath(name) {
  const parts = String(name || '').split(':');
  if (parts.length < 3) throw new Error(`Invalid Maven coordinate: ${name}`);
  const [group, artifact, version, classifier] = parts;
  const file = `${artifact}-${version}${classifier ? `-${classifier}` : ''}.jar`;
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${file}`;
}

function clampPercent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
}

/** Same as the game's logger: a v3 UUID from "OfflinePlayer:<name>". */
function offlineUuid(name) {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const raw = hash.toString('hex');
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}-${raw.slice(16, 20)}-${raw.slice(20)}`;
}

function undashUuid(uuid) {
  return String(uuid || '').replace(/-/g, '');
}

module.exports = {
  sleep,
  hex,
  sha1File,
  sha256File,
  hashFile,
  sha1Buffer,
  exists,
  isDirectory,
  sizeOf,
  mkdirp,
  readJson,
  writeJsonAtomic,
  deleteTree,
  osName,
  osVersion,
  archName,
  platformKey,
  mavenPath,
  clampPercent,
  offlineUuid,
  undashUuid,
};
