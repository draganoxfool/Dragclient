'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const releases = require('../lib/releases');

test('compares release versions numerically', () => {
  assert.equal(releases.isNewerVersion('1.0.1', '1.0.0'), true);
  assert.equal(releases.isNewerVersion('v1.1.0', '1.0.9'), true);
  assert.equal(releases.isNewerVersion('1.0', '1.0.0'), false);
  assert.equal(releases.isNewerVersion('1.0.0', '1.0.1'), false);
  assert.equal(releases.isNewerVersion('not-a-version', '1.0.0'), false);
});

test('treats a prerelease as older than the final version', () => {
  assert.equal(releases.isNewerVersion('1.0.1', '1.0.1-beta'), true);
  assert.equal(releases.isNewerVersion('1.0.1-beta', '1.0.1'), false);
  assert.equal(releases.isNewerVersion('1.0.1-beta.2', '1.0.1-beta.1'), true);
});

test('picks the setup exe and checksum file from release assets', () => {
  const release = {
    assets: [
      { name: 'Drag-Client-1.0.1-portable.exe', browser_download_url: 'https://example.test/portable' },
      { name: 'SHA256SUMS.txt', browser_download_url: 'https://example.test/sums' },
      { name: 'Drag-Client-Setup-1.0.1.exe', browser_download_url: 'https://example.test/setup' },
    ],
  };
  assert.equal(releases.installerAsset(release).name, 'Drag-Client-Setup-1.0.1.exe');
  assert.equal(releases.checksumsAsset(release).name, 'SHA256SUMS.txt');
  assert.equal(releases.installerAsset({ assets: [] }), null);
});

test('parses sha256 checksums with and without the binary marker', () => {
  const hash = 'a'.repeat(64);
  const sums = releases.parseChecksums(`${hash}  Drag-Client-Setup-1.0.1.exe\n${hash} *folder/other.exe\r\n`);
  assert.equal(sums.get('Drag-Client-Setup-1.0.1.exe'), hash);
  assert.equal(sums.get('other.exe'), hash);
  assert.equal(sums.size, 2);
  assert.equal(releases.parseChecksums('not a checksum').size, 0);
});
