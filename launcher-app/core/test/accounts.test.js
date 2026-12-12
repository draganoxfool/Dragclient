'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const core = require('../index');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dragcore-accounts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const fakeCrypto = {
  encrypt: (value) => `enc:${Buffer.from(String(value), 'utf8').toString('base64')}`,
  decrypt: (value) => {
    const text = String(value);
    if (!text.startsWith('enc:')) return text;
    return Buffer.from(text.slice(4), 'base64').toString('utf8');
  },
};

test('offline accounts use the vanilla offline UUID and persist', (t) => {
  const dir = tempDir(t);
  core.init({ dataDir: dir, crypto: fakeCrypto });

  const account = core.accounts.addOffline('Steve');
  assert.deepEqual(account, {
    id: 'offline-5627dd98-e6be-3c21-b8a8-e92344183641',
    type: 'offline',
    name: 'Steve',
    uuid: '5627dd98-e6be-3c21-b8a8-e92344183641',
    active: true,
  });
  assert.equal('accessToken' in account, false);

  assert.deepEqual(core.accounts.list(), [account]);

  // A fresh init reads the same file.
  core.init({ dataDir: dir, crypto: fakeCrypto });
  assert.deepEqual(core.accounts.list(), [account]);
});

test('add/remove/setActive manage one active account', (t) => {
  const dir = tempDir(t);
  core.init({ dataDir: dir, crypto: fakeCrypto });

  const steve = core.accounts.addOffline('Steve');
  const alex = core.accounts.addOffline('Alex');
  assert.equal(core.accounts.list().find((item) => item.id === alex.id).active, true);
  assert.equal(core.accounts.list().find((item) => item.id === steve.id).active, false);

  core.accounts.setActive(steve.id);
  assert.equal(core.accounts.list().find((item) => item.id === steve.id).active, true);
  assert.equal(core.accounts.list().find((item) => item.id === alex.id).active, false);

  assert.equal(core.accounts.remove(steve.id), true);
  assert.equal(core.accounts.list().length, 1);
  assert.equal(core.accounts.list()[0].id, alex.id);

  assert.throws(() => core.accounts.setActive('nope'), (error) => error.code === 'UNKNOWN');
});

test('invalid offline names are rejected', (t) => {
 core.init({ dataDir: tempDir(t), crypto: fakeCrypto });
  assert.throws(() => core.accounts.addOffline('ab'), (error) => error.code === 'UNKNOWN');
  assert.throws(() => core.accounts.addOffline('bad name'), (error) => error.code === 'UNKNOWN');
});

test('Microsoft tokens are encrypted on disk and never listed', (t) => {
  const dir = tempDir(t);
  core.init({ dataDir: dir, crypto: fakeCrypto });
  const store = core._store();
  const account = store.upsertMicrosoft(
    { name: 'Steve', uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5' },
    { accessToken: 'mc-secret-token', refreshToken: 'refresh-secret-token', expiresAt: Date.now() + 86400000 },
    'app-id',
  );

  assert.deepEqual(account, {
    id: 'msa-069a79f4-44e9-4726-a5be-fca90e38aaf5',
    type: 'microsoft',
    name: 'Steve',
    uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5',
    active: true,
  });
  assert.equal('accessToken' in account, false);

  const raw = fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8');
  assert.equal(raw.includes('mc-secret-token'), false);
  assert.equal(raw.includes('refresh-secret-token'), false);
  assert.match(raw, /"enc": true/);

  const launchData = store.getForLaunch(account.id);
  assert.equal(launchData.accessToken, 'mc-secret-token');
  assert.equal(launchData.refreshToken, 'refresh-secret-token');
  assert.equal(launchData.appId, 'app-id');
});

function reply(status, body) {
  return { status, text: async () => JSON.stringify(body) };
}

test('core.auth.microsoftStart stores the account and returns the public shape', async (t) => {
  const dir = tempDir(t);
  core.init({ dataDir: dir, crypto: fakeCrypto });

  const responses = [
    reply(200, { device_code: 'd', user_code: 'CODE', verification_uri: 'https://example.test', expires_in: 60, interval: 1 }),
    reply(200, { access_token: 'ms', refresh_token: 'refresh', expires_in: 3600 }),
    reply(200, { Token: 'xbl', DisplayClaims: { xui: [{ uhs: 'uhs' }] } }),
    reply(200, { Token: 'xsts' }),
    reply(200, { access_token: 'mc', expires_in: 86400 }),
    reply(200, { id: '069a79f444e94726a5befca90e38aaf5', name: 'Steve' }),
  ];
  const fetch = async () => {
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    return next;
  };

  const flow = await core.auth.microsoftStart({ appId: 'app-id', deps: { fetch, sleep: async () => {} } });
  const account = await flow.done;

  assert.equal(account.name, 'Steve');
  assert.equal(account.type, 'microsoft');
  assert.equal('accessToken' in account, false);
  assert.deepEqual(core.accounts.list().map((item) => item.id), [account.id]);
});
