'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const core = require('../index');
const external = require('../lib/external-mods');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const REAL_CATALOG = path.join(ROOT, 'launcher-app', 'core', 'data', 'external-mods.json');

const ALPHA_BYTES = Buffer.from('drag-test-alpha-jar');
const BETA_BYTES = Buffer.from('drag-test-beta-jar');

function sha1(buffer) {
  return crypto.createHash('sha1').update(buffer).digest('hex');
}

function fakeMod(id, bytes, extra) {
  return Object.assign({
    id,
    name: id === 'alpha' ? 'Alpha Mod' : 'Beta Mod',
    version: '1.0.0',
    description: `${id} description`,
    authors: ['tester'],
    license: 'MIT',
    licenseUrl: 'https://example.invalid/license',
    source: 'https://example.invalid/source',
    project: 'https://example.invalid/project',
    projectId: id === 'alpha' ? 'AAAAAAA1' : 'BBBBBBB2',
    versionId: id === 'alpha' ? 'VVVVVVV1' : 'VVVVVVV2',
    file: `${id}-1.0.0.jar`,
    size: bytes.length,
    sha1: sha1(bytes),
    defaultEnabled: false,
    requiresRestart: true,
  }, extra || {});
}

function useFakeCatalog(t) {
  external._setCatalog({
    schemaVersion: 1,
    gameVersion: '1.8.9',
    loader: 'legacy-fabric',
    mods: [fakeMod('alpha', ALPHA_BYTES), fakeMod('beta', BETA_BYTES)],
  });
  t.after(() => external._resetCatalog());
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dragcore-extmods-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function setup(t) {
  const dir = tempDir(t);
  core.init({ dataDir: dir, log: () => {} });
  return dir;
}

function modsDir(dir) {
  return path.join(dir, 'instances', '1.8.9', 'mods');
}

function disabledDir(dir) {
  return path.join(dir, 'instances', '1.8.9', 'mods-disabled');
}

function cacheDir(dir) {
  return path.join(dir, 'cache', 'mods', '1.8.9');
}

function fakeFetch(bytes, calls) {
  return async () => {
    if (calls) calls.count += 1;
    return {
      status: 200,
      body: (async function* body() { yield Buffer.from(bytes); })(),
    };
  };
}

function failingFetch() {
  return async () => {
    throw new Error('offline');
  };
}

function notRunning(t) {
  core.state.lastProcess = null;
  t.after(() => { core.state.lastProcess = null; });
}

test('shipped catalogue is valid and 1.8.9 only', () => {
  const data = JSON.parse(fs.readFileSync(REAL_CATALOG, 'utf8'));
  assert.equal(data.gameVersion, '1.8.9');
  assert.equal(data.loader, 'legacy-fabric');
  assert.ok(Array.isArray(data.mods) && data.mods.length >= 2);

  const ids = new Set();
  const files = new Set();
  for (const mod of data.mods) {
    assert.match(mod.id, /^[a-z0-9-]+$/, mod.id);
    assert.ok(!ids.has(mod.id), `duplicate id ${mod.id}`);
    assert.ok(!files.has(mod.file), `duplicate file ${mod.file}`);
    ids.add(mod.id);
    files.add(mod.file);
    assert.match(mod.file, /\.jar$/, mod.file);
    assert.match(mod.sha1, /^[0-9a-f]{40}$/, `${mod.id} sha1`);
    assert.ok(Number(mod.size) > 0, `${mod.id} size`);
    assert.ok(mod.name && mod.description, `${mod.id} text`);
    assert.ok(mod.license && mod.licenseUrl, `${mod.id} license`);
    assert.ok(mod.source.startsWith('https://'), `${mod.id} source`);
    assert.ok((mod.projectId && mod.versionId) || mod.downloadPage, `${mod.id} pinned source`);
    for (const required of mod.requires || []) {
      assert.ok(ids.has(required), `${mod.id} requires unknown ${required}`);
    }
    assert.equal(mod.defaultEnabled, false, `${mod.id} must be opt-in`);
    if (mod.downloadPage) {
      assert.equal(external.downloadUrl(mod), mod.downloadPage);
    } else {
      assert.equal(external.downloadUrl(mod),
        `https://cdn.modrinth.com/data/${mod.projectId}/versions/${mod.versionId}/${mod.file}`);
    }
  }

  assert.deepEqual([...ids].sort(), ['ksyxis', 'optifabric', 'optifine', 'phosphor-legacy']);
});

test('list starts empty and reports no cache', (t) => {
  notRunning(t);
  const dir = setup(t);
  useFakeCatalog(t);

  const entries = core.mods.external.list();
  assert.equal(entries.length, 2);
  for (const entry of entries) {
    assert.equal(entry.installed, false);
    assert.equal(entry.enabled, false);
    assert.equal(entry.cached, false);
    assert.equal(entry.safeMode, false);
  }
  assert.equal(fs.existsSync(modsDir(dir)), false);
});

test('install downloads once, verifies and copies into mods/', async (t) => {
  notRunning(t);
  const dir = setup(t);
  useFakeCatalog(t);
  const calls = { count: 0 };

  const result = await core.mods.external.install('alpha', { fetch: fakeFetch(ALPHA_BYTES, calls) });
  assert.equal(result.installed, true);
  assert.equal(result.changed, true);
  assert.equal(result.fromCache, false);
  assert.equal(calls.count, 1);

  const jar = path.join(modsDir(dir), 'alpha-1.0.0.jar');
  const cached = path.join(cacheDir(dir), 'alpha-1.0.0.jar');
  assert.ok(fs.existsSync(jar));
  assert.ok(fs.existsSync(cached));
  assert.equal(crypto.createHash('sha1').update(fs.readFileSync(jar)).digest('hex'), sha1(ALPHA_BYTES));
  assert.equal(fs.existsSync(`${jar}.tmp`), false);

  const entry = core.mods.external.list().find((mod) => mod.id === 'alpha');
  assert.equal(entry.installed, true);
  assert.equal(entry.enabled, true);
  assert.equal(entry.cached, true);

  const again = await core.mods.external.install('alpha', { fetch: fakeFetch(ALPHA_BYTES, calls) });
  assert.equal(again.changed, false);
  assert.equal(again.fromCache, true);
  assert.equal(calls.count, 1, 'valid jar is not downloaded twice');
});

test('cached jar installs with no network', async (t) => {
  notRunning(t);
  const dir = setup(t);
  useFakeCatalog(t);

  await core.mods.external.install('alpha', { fetch: fakeFetch(ALPHA_BYTES) });
  fs.rmSync(path.join(modsDir(dir), 'alpha-1.0.0.jar'));

  const result = await core.mods.external.install('alpha', { fetch: failingFetch() });
  assert.equal(result.installed, true);
  assert.equal(result.fromCache, true);
  assert.ok(fs.existsSync(path.join(modsDir(dir), 'alpha-1.0.0.jar')));
});

test('checksum mismatch leaves nothing behind', async (t) => {
  notRunning(t);
  const dir = setup(t);
  useFakeCatalog(t);

  await assert.rejects(
    () => core.mods.external.install('alpha', { fetch: fakeFetch(Buffer.alloc(ALPHA_BYTES.length, 0x78)) }),
    (error) => error.code === 'HASH_MISMATCH',
  );
  assert.equal(fs.existsSync(path.join(modsDir(dir), 'alpha-1.0.0.jar')), false);
  assert.equal(fs.existsSync(path.join(cacheDir(dir), 'alpha-1.0.0.jar')), false);
});

test('installing a mod installs its required dependencies', async (t) => {
  notRunning(t);
  const dir = setup(t);
  external._setCatalog({
    schemaVersion: 1,
    gameVersion: '1.8.9',
    loader: 'legacy-fabric',
    mods: [
      fakeMod('alpha', ALPHA_BYTES),
      fakeMod('beta', BETA_BYTES, { requires: ['alpha'] }),
    ],
  });
  t.after(() => external._resetCatalog());

  const fetch = async (url) => {
    const bytes = url.includes('alpha') ? ALPHA_BYTES : BETA_BYTES;
    return { status: 200, body: (async function* body() { yield Buffer.from(bytes); })() };
  };
  const result = await core.mods.external.install('beta', { fetch });
  assert.equal(result.installed, true);
  assert.equal(result.dependencies.length, 1);
  assert.equal(result.dependencies[0].id, 'alpha');
  assert.ok(fs.existsSync(path.join(modsDir(dir), 'alpha-1.0.0.jar')));
  assert.ok(fs.existsSync(path.join(modsDir(dir), 'beta-1.0.0.jar')));
});

test('remove is idempotent and never touches user jars', async (t) => {
  notRunning(t);
  const dir = setup(t);
  useFakeCatalog(t);

  fs.mkdirSync(modsDir(dir), { recursive: true });
  const userJar = path.join(modsDir(dir), 'my-own-mod.jar');
  fs.writeFileSync(userJar, 'user');

  await core.mods.external.install('alpha', { fetch: fakeFetch(ALPHA_BYTES) });
  const first = core.mods.external.remove('alpha');
  assert.equal(first.changed, true);
  assert.equal(fs.existsSync(path.join(modsDir(dir), 'alpha-1.0.0.jar')), false);
  assert.ok(fs.existsSync(userJar), 'user jar survives');

  const second = core.mods.external.remove('alpha');
  assert.equal(second.changed, false);
  assert.ok(fs.existsSync(userJar));
});

test('unknown id and bad input are rejected', async (t) => {
  notRunning(t);
  setup(t);
  useFakeCatalog(t);

  await assert.rejects(() => core.mods.external.install('nope'), (error) => /no optional mod called/i.test(error.message));
  await assert.rejects(() => core.mods.external.install(''), (error) => /no optional mod called/i.test(error.message));
  await assert.rejects(
    () => core.mods.external.setEnabled('alpha', 'yes'),
    (error) => /switched on or off/i.test(error.message),
  );
});

test('install and remove refuse while the game is running', async (t) => {
  setup(t);
  useFakeCatalog(t);
  core.state.lastProcess = { exitCode: null, signalCode: null };
  t.after(() => { core.state.lastProcess = null; });

  await assert.rejects(
    () => core.mods.external.install('alpha', { fetch: fakeFetch(ALPHA_BYTES) }),
    (error) => /close minecraft/i.test(error.message),
  );
  assert.throws(() => core.mods.external.remove('alpha'), /close minecraft/i);
  assert.throws(() => core.mods.external.safeMode.set(true), /close minecraft/i);
});

test('safe mode moves catalogue jars aside and restore puts them back', async (t) => {
  notRunning(t);
  const dir = setup(t);
  useFakeCatalog(t);

  fs.mkdirSync(modsDir(dir), { recursive: true });
  const userJar = path.join(modsDir(dir), 'dragclient-1.8.9.jar');
  fs.writeFileSync(userJar, 'client');

  await core.mods.external.install('alpha', { fetch: fakeFetch(ALPHA_BYTES) });
  await core.mods.external.install('beta', { fetch: fakeFetch(BETA_BYTES) });

  assert.equal(core.mods.external.safeMode.get(), false);
  core.mods.external.safeMode.set(true);
  assert.equal(core.mods.external.safeMode.get(), true);

  const prepared = external.prepareLaunch();
  assert.equal(prepared.safeMode, true);
  assert.deepEqual(prepared.moved.sort(), ['alpha-1.0.0.jar', 'beta-1.0.0.jar']);
  assert.deepEqual(fs.readdirSync(modsDir(dir)).sort(), ['dragclient-1.8.9.jar']);
  assert.deepEqual(fs.readdirSync(disabledDir(dir)).sort(), ['alpha-1.0.0.jar', 'beta-1.0.0.jar']);

  external.restore();
  assert.deepEqual(fs.readdirSync(modsDir(dir)).sort(), ['alpha-1.0.0.jar', 'beta-1.0.0.jar', 'dragclient-1.8.9.jar']);
  assert.equal(fs.existsSync(disabledDir(dir)) ? fs.readdirSync(disabledDir(dir)).length : 0, 0);

  core.mods.external.safeMode.set(false);
  assert.equal(core.mods.external.safeMode.get(), false);
});

test('safe mode setting survives a new core init', (t) => {
  notRunning(t);
  const dir = setup(t);
  useFakeCatalog(t);

  core.mods.external.safeMode.set(true);
  core.init({ dataDir: dir, log: () => {} });
  assert.equal(core.mods.external.safeMode.get(), true);
  const stored = JSON.parse(fs.readFileSync(path.join(dir, 'launcher.json'), 'utf8'));
  assert.equal(stored.safeMode, true);
});

test('prepareLaunch with safe mode off leaves the mods folder alone', async (t) => {
  notRunning(t);
  const dir = setup(t);
  useFakeCatalog(t);
  await core.mods.external.install('alpha', { fetch: fakeFetch(ALPHA_BYTES) });

  const result = external.prepareLaunch();
  assert.deepEqual(result, { safeMode: false, moved: [] });
  assert.ok(fs.existsSync(path.join(modsDir(dir), 'alpha-1.0.0.jar')));
});

test('a download-page mod resolves its link and installs', async (t) => {
  notRunning(t);
  const dir = setup(t);
  const bytes = Buffer.from('example-download-page-jar');
  const page = 'https://example.invalid/adloadx?f=example.jar';
  const direct = 'https://example.invalid/downloadx?f=example.jar&x=abc';
  external._setCatalog({
    schemaVersion: 1,
    gameVersion: '1.8.9',
    loader: 'legacy-fabric',
    mods: [fakeMod('gamma', bytes, { projectId: undefined, versionId: undefined, downloadPage: page })],
  });
  t.after(() => external._resetCatalog());

  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ url, referer: init && init.headers && init.headers.Referer });
    if (url === page) {
      return { status: 200, text: async () => `<a href='downloadx?f=example.jar&x=abc'>Download</a>` };
    }
    if (url === direct) {
      return { status: 200, body: (async function* body() { yield bytes; })() };
    }
    throw new Error(`unexpected URL ${url}`);
  };

  const result = await core.mods.external.install('gamma', { fetch });
  assert.equal(result.installed, true);
  assert.equal(seen[0].url, page);
  assert.equal(seen[0].referer, 'https://optifine.net/downloads');
  assert.equal(seen[1].url, direct);
  assert.equal(fs.readFileSync(path.join(modsDir(dir), 'gamma-1.0.0.jar'), 'utf8'), bytes.toString());
});
