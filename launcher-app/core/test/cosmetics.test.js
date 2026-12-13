'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const core = require('../index');

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dragcore-cosmetics-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  core.init({ dataDir: dir, log: () => {} });
  return dir;
}

function loadout(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'instances', '1.8.9', 'dragclient', 'cosmetics.json'), 'utf8')).loadout;
}

test('a fresh data folder lists every cosmetic as not worn', (t) => {
  setup(t);
  const list = core.cosmetics.list();
  assert.equal(list.length, 5);
  assert.ok(list.every((item) => item.equipped === false));
});

test('equip saves one per slot and keeps other data', (t) => {
  const dir = setup(t);
  const file = path.join(dir, 'instances', '1.8.9', 'dragclient', 'cosmetics.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ loadout: { equipped: { CAPE: 'cape_galaxy' }, colors: { cape_galaxy: 'FF00FF00' } } }));

  const list = core.cosmetics.equip('hat_crown', true);
  assert.equal(list.find((item) => item.id === 'hat_crown').equipped, true);
  assert.equal(list.find((item) => item.id === 'cape_galaxy').equipped, true);

  const saved = loadout(dir);
  assert.equal(saved.equipped.HAT, 'hat_crown');
  assert.equal(saved.equipped.CAPE, 'cape_galaxy');
  assert.deepEqual(saved.colors, { cape_galaxy: 'FF00FF00' });

  core.cosmetics.equip('cape_aurora', true);
  assert.equal(loadout(dir).equipped.CAPE, 'cape_aurora', 'one cape at a time');
});

test('unequip removes only the matching slot', (t) => {
  const dir = setup(t);
  core.cosmetics.equip('wings_angel', true);
  core.cosmetics.equip('wings_angel', false);
  assert.equal('WINGS' in loadout(dir).equipped, false);
});

test('bad cosmetic input is refused', (t) => {
  const dir = setup(t);
  assert.throws(() => core.cosmetics.equip('nope', true), /no cosmetic called/);
  assert.throws(() => core.cosmetics.equip('cape_aurora', 'yes'), /worn or taken off/);
  assert.equal(fs.existsSync(path.join(dir, 'instances', '1.8.9', 'dragclient', 'cosmetics.json')), false);
});
