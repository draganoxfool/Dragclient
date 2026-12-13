'use strict';

const fs = require('fs');
const path = require('path');

const util = require('./util');
const stateModule = require('./state');
const { CoreError } = require('./errors');

/**
 * The launcher shows a small set of the local cosmetic catalogue. Cosmetics are
 * offline only: the loadout lives in <instance>/dragclient/cosmetics.json and is
 * never sent to a server.
 */
const CATALOG = [
  { id: 'cape_aurora', name: 'Aurora Borealis', category: 'capes', type: 'CAPE' },
  { id: 'cape_galaxy', name: 'Galaxy', category: 'capes', type: 'CAPE' },
  { id: 'hat_crown', name: 'Royal Crown', category: 'hats', type: 'HAT' },
  { id: 'hat_horns', name: 'Demon Horns', category: 'hats', type: 'HAT' },
  { id: 'wings_angel', name: 'Angel Wings', category: 'wings', type: 'WINGS' },
];

function file() {
  return path.join(stateModule.paths().clientData, 'cosmetics.json');
}

function read() {
  const data = util.readJson(file(), null);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { loadout: { equipped: {} } };
  if (!data.loadout || typeof data.loadout !== 'object' || Array.isArray(data.loadout)) data.loadout = {};
  if (!data.loadout.equipped || typeof data.loadout.equipped !== 'object' || Array.isArray(data.loadout.equipped)) {
    data.loadout.equipped = {};
  }
  return data;
}

function list() {
  const equipped = read().loadout.equipped;
  return CATALOG.map((item) => ({
    id: item.id,
    name: item.name,
    category: item.category,
    equipped: equipped[item.type] === item.id,
  }));
}

function equip(id, equipped) {
  if (typeof equipped !== 'boolean') throw new CoreError('UNKNOWN', 'A cosmetic can only be worn or taken off.');
  const item = CATALOG.find((entry) => entry.id === String(id || ''));
  if (!item) throw new CoreError('UNKNOWN', `There is no cosmetic called "${id}".`);

  const data = read();
  const equippedMap = data.loadout.equipped;
  if (equipped) {
    equippedMap[item.type] = item.id;
  } else if (equippedMap[item.type] === item.id) {
    delete equippedMap[item.type];
  }
  try {
    util.writeJsonAtomic(file(), data);
  } catch (error) {
    throw new CoreError('UNKNOWN', 'The cosmetic could not be saved. Close Minecraft and try again.', error);
  }
  return list();
}

module.exports = { list, equip, CATALOG };
