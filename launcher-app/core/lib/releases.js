'use strict';

/** Helpers for launcher releases: version comparison, asset selection and checksums. */

function parseVersion(value) {
  const text = String(value || '').trim().replace(/^v/i, '');
  const match = text.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!match) return null;
  return {
    core: [Number(match[1]), Number(match[2] || 0), Number(match[3] || 0)],
    pre: match[4] ? match[4].split('.') : [],
  };
}

function compareIdentifiers(a, b) {
  const aNumber = /^\d+$/.test(a);
  const bNumber = /^\d+$/.test(b);
  if (aNumber && bNumber) return Number(a) - Number(b);
  if (aNumber) return -1;
  if (bNumber) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareVersions(a, b) {
  const left = typeof a === 'object' && a ? a : parseVersion(a);
  const right = typeof b === 'object' && b ? b : parseVersion(b);
  if (!left || !right) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (left.core[i] !== right.core[i]) return left.core[i] > right.core[i] ? 1 : -1;
  }
  if (!left.pre.length && !right.pre.length) return 0;
  if (!left.pre.length) return 1;
  if (!right.pre.length) return -1;
  const count = Math.max(left.pre.length, right.pre.length);
  for (let i = 0; i < count; i += 1) {
    if (left.pre[i] == null) return -1;
    if (right.pre[i] == null) return 1;
    const diff = compareIdentifiers(left.pre[i], right.pre[i]);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function isNewerVersion(remote, local) {
  const a = parseVersion(remote);
  const b = parseVersion(local);
  if (!a || !b) return false;
  return compareVersions(a, b) > 0;
}

function installerAsset(release) {
  if (!release || !Array.isArray(release.assets)) return null;
  return release.assets.find((asset) => asset && /^Drag-Client-Setup-.*\.exe$/i.test(String(asset.name || ''))) || null;
}

function checksumsAsset(release) {
  if (!release || !Array.isArray(release.assets)) return null;
  return release.assets.find((asset) => asset && /^SHA256SUMS\.txt$/i.test(String(asset.name || ''))) || null;
}

function parseChecksums(text) {
  const sums = new Map();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const match = raw.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (!match) continue;
    const name = match[2].trim().split(/[\\/]/).pop();
    if (name) sums.set(name, match[1].toLowerCase());
  }
  return sums;
}

module.exports = {
  parseVersion,
  compareVersions,
  isNewerVersion,
  installerAsset,
  checksumsAsset,
  parseChecksums,
};
