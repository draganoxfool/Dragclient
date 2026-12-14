'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const core = require('../index');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CATALOG = require('../data/modules.json');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dragcore-mods-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function setup(t) {
  const dir = tempDir(t);
  core.init({ dataDir: dir, log: () => {} });
  return dir;
}

function profilePath(dir, name = 'default') {
  return path.join(dir, 'instances', '1.8.9', 'dragclient', 'profiles', `${name}.json`);
}

function readProfile(dir, name = 'default') {
  return JSON.parse(fs.readFileSync(profilePath(dir, name), 'utf8'));
}

function byId(id) {
  const found = CATALOG.modules.find((module) => module.id === id);
  assert.ok(found, `catalogue has ${id}`);
  return found;
}

test('catalogue has 96 modules plus the client entry', () => {
  assert.equal(CATALOG.modules.length, 97);
  assert.equal(CATALOG.modules.filter((module) => module.category !== 'client').length, 96);

  const ids = new Set();
  for (const module of CATALOG.modules) {
    assert.match(module.id, /^[a-z0-9_]+$/, module.id);
    assert.ok(!ids.has(module.id), `unique id ${module.id}`);
    ids.add(module.id);
    assert.ok(module.name && module.description, `${module.id} has text`);
    assert.ok(['hud', 'pvp', 'visual', 'utility', 'social', 'client'].includes(module.category), module.category);
  }

  const client = byId('client');
  assert.equal(client.category, 'client');
  assert.equal(client.toggleable, false);
});

test('generated catalogue is current', () => {
  const tool = path.join(ROOT, 'launcher-app', 'core', 'tools', 'generate-modules.js');
  const output = execFileSync(process.execPath, [tool, '--check'], { encoding: 'utf8' });
  assert.match(output, /up to date \(97 modules\)/);
});

test('list returns the contract fields with catalogue defaults', (t) => {
  setup(t);
  const mods = core.mods.list();
  assert.equal(mods.length, 97);

  for (const mod of mods) {
    assert.deepEqual(Object.keys(mod).sort(), ['category', 'description', 'enabled', 'id', 'name']);
  }

  const fps = mods.find((mod) => mod.id === 'fps');
  assert.equal(fps.enabled, byId('fps').defaultEnabled);
  const client = mods.find((mod) => mod.id === 'client');
  assert.equal(client.enabled, true);
});

test('toggle saves one module and keeps other settings', (t) => {
  const dir = setup(t);
  const before = !byId('fps').defaultEnabled;

  const mods = core.mods.toggle('fps', before);
  assert.equal(mods.find((mod) => mod.id === 'fps').enabled, before);

  // Existing data must survive a toggle.
  fs.mkdirSync(path.dirname(profilePath(dir)), { recursive: true });
  fs.writeFileSync(profilePath(dir), JSON.stringify({
    version: 7,
    extra: 'keep me',
    modules: {
      fps: { enabled: before, key: { code: 44 }, settings: { fancy: true } },
      zoom: { enabled: true, settings: { amount: 4 } },
    },
  }));

  core.mods.toggle('fps', !before);
  const saved = readProfile(dir);
  assert.equal(saved.version, 7);
  assert.equal(saved.extra, 'keep me');
  assert.equal(saved.modules.fps.enabled, !before);
  assert.deepEqual(saved.modules.fps.key, { code: 44 });
  assert.deepEqual(saved.modules.fps.settings, { fancy: true });
  assert.deepEqual(saved.modules.zoom, { enabled: true, settings: { amount: 4 } });
  assert.equal(core.mods.list().find((mod) => mod.id === 'fps').enabled, !before);
});

test('toggle writes to the active profile only', (t) => {
  const dir = setup(t);
  const clientData = path.join(dir, 'instances', '1.8.9', 'dragclient');
  fs.mkdirSync(path.join(clientData, 'profiles'), { recursive: true });
  fs.writeFileSync(path.join(clientData, 'client.json'), JSON.stringify({ profile: 'pvp' }));

  core.mods.toggle('cps', true);

  assert.equal(readProfile(dir, 'pvp').modules.cps.enabled, true);
  assert.equal(fs.existsSync(profilePath(dir, 'default')), false);
});

test('toggle rejects bad input and the client entry', (t) => {
  const dir = setup(t);

  assert.throws(() => core.mods.toggle('nope', true), /no module called "nope"/);
  assert.throws(() => core.mods.toggle('fps', 'yes'), /only be switched on or off/);
  assert.throws(() => core.mods.toggle('fps'), /only be switched on or off/);
  assert.throws(() => core.mods.toggle('client', false), /cannot be turned off/);
  assert.equal(fs.existsSync(profilePath(dir)), false);
});

test('toggle refuses while the game is running', (t) => {
  setup(t);
  const previous = core.state.lastProcess;
  core.state.lastProcess = { exitCode: null, signalCode: null };
  try {
    assert.throws(() => core.mods.toggle('fps', false), /Close Minecraft/);
    assert.equal(core.mods.list().find((mod) => mod.id === 'fps').enabled, byId('fps').defaultEnabled);
  } finally {
    core.state.lastProcess = previous;
  }
});

test('remove deletes only Drag Client jars', (t) => {
  const dir = setup(t);
  const modsDir = path.join(dir, 'instances', '1.8.9', 'mods');
  fs.mkdirSync(modsDir, { recursive: true });
  fs.writeFileSync(path.join(modsDir, 'dragclient-1.8.9-old.jar'), 'old');
  fs.writeFileSync(path.join(modsDir, 'DragClient-renamed.jar'), 'renamed');
  fs.writeFileSync(path.join(modsDir, 'Ksyxis-1.4.6.jar'), 'keep');

  const result = core.mods.remove();
  assert.equal(result.removed.length, 2);
  assert.equal(fs.existsSync(path.join(modsDir, 'Ksyxis-1.4.6.jar')), true);
  assert.equal(fs.existsSync(path.join(modsDir, 'dragclient-1.8.9-old.jar')), false);
  assert.equal(fs.existsSync(path.join(modsDir, 'DragClient-renamed.jar')), false);
});

test('reinstall replaces stale jars and verifies the bundled jar', async (t) => {
  const dir = setup(t);
  const modsDir = path.join(dir, 'instances', '1.8.9', 'mods');
  const source = path.join(dir, 'dragclient-1.8.9-1.0.1.jar');
  fs.mkdirSync(modsDir, { recursive: true });
  fs.writeFileSync(path.join(modsDir, 'dragclient-1.8.9-0.1.7-beta.jar'), 'old');
  fs.writeFileSync(path.join(modsDir, 'other.jar'), 'keep');
  fs.writeFileSync(source, 'new jar');

  const result = await core.mods.reinstall(source);
  assert.equal(result.changed, true);
  assert.equal(result.path, path.join(modsDir, 'dragclient-1.8.9-1.0.1.jar'));
  assert.equal(fs.readFileSync(result.path, 'utf8'), 'new jar');
  assert.equal(fs.existsSync(path.join(modsDir, 'dragclient-1.8.9-0.1.7-beta.jar')), false);
  assert.equal(fs.existsSync(path.join(modsDir, 'other.jar')), true);
});

test('remove and reinstall refuse while the game is running', async (t) => {
  const dir = setup(t);
  const previous = core.state.lastProcess;
  core.state.lastProcess = { exitCode: null, signalCode: null };
  try {
    assert.throws(() => core.mods.remove(), /Close Minecraft/);
    await assert.rejects(core.mods.reinstall(path.join(dir, 'jar.jar')), /Close Minecraft/);
  } finally {
    core.state.lastProcess = previous;
  }
});

test('a damaged profile is backed up instead of being overwritten', (t) => {
  const dir = setup(t);
  fs.mkdirSync(path.dirname(profilePath(dir)), { recursive: true });
  fs.writeFileSync(profilePath(dir), '{ not json');

  const mods = core.mods.list();
  assert.equal(mods.find((mod) => mod.id === 'fps').enabled, byId('fps').defaultEnabled);

  core.mods.toggle('fps', true);

  const backups = fs.readdirSync(path.dirname(profilePath(dir))).filter((name) => name.includes('.corrupt-'));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(path.join(path.dirname(profilePath(dir)), backups[0]), 'utf8'), '{ not json');
  assert.equal(readProfile(dir).modules.fps.enabled, true);
});
