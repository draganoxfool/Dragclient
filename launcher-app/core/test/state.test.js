'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const core = require('../index');
const state = require('../lib/state');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dragcore-state-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('paths derive every folder from the data directory', (t) => {
  const dir = tempDir(t);
  core.init({ dataDir: dir, log: () => {} });
  const paths = state.paths();
  assert.equal(paths.dataDir, path.resolve(dir));
  assert.equal(paths.instance, path.join(path.resolve(dir), 'instances', '1.8.9'));
  assert.equal(paths.gameLog, path.join(paths.instance, 'logs', 'launcher.log'));
  assert.equal(paths.clientData, path.join(paths.instance, 'dragclient'));
});

test('legacy coolclient data is migrated once and kept', (t) => {
  const dir = tempDir(t);
  core.init({ dataDir: dir, log: () => {} });
  const resourcePack = path.join(state.paths().instance, 'coolclient', 'profiles', 'default.json');
  fs.mkdirSync(path.dirname(resourcePack), { recursive: true });
  fs.writeFileSync(resourcePack, '{"modules":{"fps":{"enabled":true}}}');

  assert.equal(state.migrateLegacyClientData(), true);
  const modern = path.join(state.paths().instance, 'dragclient', 'profiles', 'default.json');
  assert.equal(fs.readFileSync(modern, 'utf8'), '{"modules":{"fps":{"enabled":true}}}');
  assert.equal(fs.existsSync(path.join(state.paths().instance, 'coolclient')), false);

  assert.equal(state.migrateLegacyClientData(), false);
});

test('existing modern client data wins over a stale legacy folder', (t) => {
  const dir = tempDir(t);
  core.init({ dataDir: dir, log: () => {} });
  const instance = state.paths().instance;
  fs.mkdirSync(path.join(instance, 'dragclient'), { recursive: true });
  fs.mkdirSync(path.join(instance, 'coolclient'), { recursive: true });
  fs.writeFileSync(path.join(instance, 'coolclient', 'marker'), 'old');
  fs.writeFileSync(path.join(instance, 'dragclient', 'marker'), 'new');

  assert.equal(state.resolveClientData(instance), path.join(instance, 'dragclient'));
  assert.equal(state.migrateLegacyClientData(), false);
  assert.equal(fs.readFileSync(path.join(instance, 'dragclient', 'marker'), 'utf8'), 'new');
});

test('launcher profile helpers preserve settings for the active profile', (t) => {
  const dir = tempDir(t);
  core.init({ dataDir: dir, log: () => {} });
  const paths = state.paths();
  fs.mkdirSync(path.join(paths.clientData, 'profiles'), { recursive: true });
  fs.writeFileSync(path.join(paths.clientData, 'client.json'), JSON.stringify({ profile: 'pvp' }));
  fs.writeFileSync(path.join(paths.clientData, 'profiles', 'pvp.json'), JSON.stringify({
    version: 1,
    modules: { fps: { enabled: false, x: 4 } },
  }));

  const mods = core.mods.list();
  assert.equal(mods.find((mod) => mod.id === 'fps').enabled, false);
  core.mods.toggle('fps', true);
  const saved = JSON.parse(fs.readFileSync(path.join(paths.clientData, 'profiles', 'pvp.json'), 'utf8'));
  assert.equal(saved.modules.fps.enabled, true);
  assert.equal(saved.modules.fps.x, 4);
  assert.equal(fs.existsSync(path.join(paths.clientData, 'profiles', 'default.json')), false);
});
