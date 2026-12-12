'use strict';

const path = require('path');

const util = require('./util');
const { paths } = require('./state');
const { CoreError, isCoreError } = require('./errors');

function publicAccount(record, selectedId) {
  return {
    id: record.id,
    type: record.type,
    name: record.name,
    uuid: record.uuid,
    active: record.id === selectedId,
  };
}

function validOfflineName(name) {
  return typeof name === 'string' && /^[A-Za-z0-9_]{3,16}$/.test(name);
}

/**
 * accounts.json store. Access/refresh tokens never leave this module: callers
 * only ever see { id, type, name, uuid, active }.
 */
class AccountStore {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'accounts.json');
    this.records = [];
    this.selected = null;
    this.load();
  }

  load() {
    const data = util.readJson(this.file, null);
    if (!data || !Array.isArray(data.accounts)) return;
    this.selected = data.selected || null;
    this.records = data.accounts.filter((record) => record && record.id && record.uuid && record.name);
    // Accept the old launcher's "msa" spelling if a user migrates a file.
    for (const record of this.records) {
      if (record.type === 'msa') record.type = 'microsoft';
    }
    if (!this.records.some((record) => record.id === this.selected)) {
      this.selected = this.records.length ? this.records[0].id : null;
    }
  }

  save() {
    util.writeJsonAtomic(this.file, {
      selected: this.selected,
      accounts: this.records,
    });
  }

  list() {
    return this.records.map((record) => publicAccount(record, this.selected));
  }

  active() {
    const record = this.records.find((item) => item.id === this.selected) || this.records[0] || null;
    return record ? publicAccount(record, record.id) : null;
  }

  addOffline(name) {
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!validOfflineName(clean)) {
      throw new CoreError('UNKNOWN', 'Names must be 3 to 16 letters, numbers or underscores.');
    }
    const uuid = util.offlineUuid(clean);
    const id = `offline-${uuid}`;
    let record = this.records.find((item) => item.id === id);
    if (!record) {
      record = {
        id,
        type: 'offline',
        name: clean,
        uuid,
        accessToken: '0',
        enc: false,
      };
      this.records.push(record);
    }
    this.selected = id;
    this.save();
    return publicAccount(record, this.selected);
  }

  remove(id) {
    const index = this.records.findIndex((item) => item.id === id);
    if (index < 0) return false;
    this.records.splice(index, 1);
    if (this.selected === id) this.selected = this.records.length ? this.records[0].id : null;
    this.save();
    return true;
  }

  setActive(id) {
    const record = this.records.find((item) => item.id === id);
    if (!record) throw new CoreError('UNKNOWN', 'That account is no longer in the account list.');
    this.selected = id;
    this.save();
    return publicAccount(record, this.selected);
  }

  requireCrypto() {
    const { state } = require('./state');
    const crypto = state.crypto;
    if (!crypto || typeof crypto.encrypt !== 'function' || typeof crypto.decrypt !== 'function') {
      throw new CoreError('UNKNOWN', 'Microsoft tokens need encrypted storage. Restart the launcher, or use an offline account.');
    }
    return crypto;
  }

  encryptToken(value) {
    if (value == null) return null;
    try {
      return String(this.requireCrypto().encrypt(String(value)));
    } catch (error) {
      if (isCoreError(error)) throw error;
      throw new CoreError('UNKNOWN', 'Microsoft tokens could not be encrypted with the system credential store. Restart the launcher, or use an offline account.', error);
    }
  }

  decryptToken(value, encrypted) {
    if (value == null) return null;
    if (!encrypted) return String(value);
    try {
      const decrypted = this.requireCrypto().decrypt(String(value));
      if (typeof decrypted !== 'string') throw new Error('decrypt() did not return a string');
      return decrypted;
    } catch (error) {
      throw new CoreError('AUTH_EXPIRED', 'Your saved Microsoft session could not be read. Sign in again to play online.', error);
    }
  }

  upsertMicrosoft(profile, tokens, appId) {
    const uuid = profile.uuid;
    const id = `msa-${uuid}`;
    const record = {
      id,
      type: 'microsoft',
      name: profile.name,
      uuid,
      accessToken: this.encryptToken(tokens.accessToken),
      refreshToken: this.encryptToken(tokens.refreshToken),
      enc: true,
      expiresAt: Number(tokens.expiresAt) || 0,
      appId: appId || null,
    };
    const index = this.records.findIndex((item) => item.id === id);
    if (index >= 0) this.records[index] = record;
    else this.records.push(record);
    this.selected = id;
    this.save();
    return publicAccount(record, this.selected);
  }

  updateTokens(id, tokens, appId) {
    const record = this.records.find((item) => item.id === id);
    if (!record) return false;
    record.accessToken = this.encryptToken(tokens.accessToken);
    if (tokens.refreshToken) record.refreshToken = this.encryptToken(tokens.refreshToken);
    record.enc = true;
    record.expiresAt = Number(tokens.expiresAt) || 0;
    if (appId) record.appId = appId;
    this.save();
    return true;
  }

  /** Internal: launch data including the decrypted session. Never expose to callers. */
  getForLaunch(id) {
    const record = this.records.find((item) => item.id === id);
    if (!record) throw new CoreError('UNKNOWN', 'That account is no longer in the account list.');
    return {
      id: record.id,
      type: record.type,
      name: record.name,
      uuid: record.uuid,
      active: record.id === this.selected,
      accessToken: this.decryptToken(record.accessToken, Boolean(record.enc)),
      refreshToken: this.decryptToken(record.refreshToken, Boolean(record.enc)),
      expiresAt: Number(record.expiresAt) || 0,
      appId: record.appId || null,
    };
  }

  getRecord(id) {
    return this.records.find((item) => item.id === id) || null;
  }
}

module.exports = { AccountStore, publicAccount, validOfflineName };
