'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const auth = require('../lib/auth');

function reply(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => (body == null ? '' : JSON.stringify(body)),
  };
}

function mockFetch(responses) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (!responses.length) throw new Error(`Unexpected request: ${url}`);
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return reply(next.status, next.body);
  };
  return { fetch, calls };
}

const DEVICE = {
  status: 200,
  body: {
    device_code: 'device-123',
    user_code: 'ABCD-EFGH',
    verification_uri: 'https://www.microsoft.com/link',
    expires_in: 900,
    interval: 1,
  },
};

const TOKEN = {
  status: 200,
  body: {
    access_token: 'ms-access',
    refresh_token: 'ms-refresh',
    expires_in: 3600,
  },
};

const XBL = {
  status: 200,
  body: {
    Token: 'xbl-token',
    DisplayClaims: { xui: [{ uhs: 'uhs-1' }] },
  },
};

const XSTS = { status: 200, body: { Token: 'xsts-token' } };

const MC = {
  status: 200,
  body: { access_token: 'mc-access', expires_in: 86400 },
};

const PROFILE = {
  status: 200,
  body: { id: '069a79f444e94726a5befca90e38aaf5', name: 'Steve' },
};

const deps = { sleep: async () => {} };

test('device-code sign-in walks Microsoft -> Xbox -> Minecraft and returns only the account', async () => {
  const mock = mockFetch([DEVICE, TOKEN, XBL, XSTS, MC, PROFILE]);
  const flow = await auth.microsoftStart({ appId: 'app-id' }, { ...deps, fetch: mock.fetch });

  assert.equal(flow.userCode, 'ABCD-EFGH');
  assert.equal(flow.verificationUri, 'https://www.microsoft.com/link');
  assert.equal(flow.expiresIn, 900);

  const result = await flow.done;
  assert.deepEqual(result.account, {
    id: 'msa-069a79f4-44e9-4726-a5be-fca90e38aaf5',
    type: 'microsoft',
    name: 'Steve',
    uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5',
  });
  assert.equal('accessToken' in result.account, false);
  assert.equal(result.tokens.accessToken, 'mc-access');
  assert.equal(result.tokens.refreshToken, 'ms-refresh');

  assert.equal(mock.calls[0].url, 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode');
  assert.match(String(mock.calls[0].init.body), /client_id=app-id/);
  assert.match(String(mock.calls[0].init.body), /XboxLive\.signin/);
  assert.equal(mock.calls[2].url, 'https://user.auth.xboxlive.com/user/authenticate');
  assert.equal(mock.calls[3].url, 'https://xsts.auth.xboxlive.com/xsts/authorize');
  assert.equal(mock.calls[4].url, 'https://api.minecraftservices.com/authentication/login_with_xbox');
  assert.equal(mock.calls[5].url, 'https://api.minecraftservices.com/minecraft/profile');
  assert.match(String(mock.calls[4].init.body), /XBL3\.0 x=uhs-1;xsts-token/);
});

test('polls through authorization_pending', async () => {
  const mock = mockFetch([
    DEVICE,
    { status: 400, body: { error: 'authorization_pending' } },
    TOKEN, XBL, XSTS, MC, PROFILE,
  ]);
  const flow = await auth.microsoftStart({ appId: 'app-id' }, { ...deps, fetch: mock.fetch });
  const result = await flow.done;
  assert.equal(result.account.name, 'Steve');
  assert.equal(mock.calls.filter((call) => call.url.endsWith('/token')).length, 2);
});

test('maps a 403 from Minecraft to NOT_APPROVED with the approval message', async () => {
  const mock = mockFetch([DEVICE, TOKEN, XBL, XSTS, { status: 403, body: {} }]);
  const flow = await auth.microsoftStart({ appId: 'app-id' }, { ...deps, fetch: mock.fetch });
  await assert.rejects(flow.done, (error) => {
    assert.equal(error.code, 'NOT_APPROVED');
    assert.equal(error.message, auth.NOT_APPROVED_MESSAGE);
    return true;
  });
});

test('maps a missing Minecraft profile to NO_OWNERSHIP', async () => {
  const mock = mockFetch([DEVICE, TOKEN, XBL, XSTS, MC, { status: 404, body: {} }]);
  const flow = await auth.microsoftStart({ appId: 'app-id' }, { ...deps, fetch: mock.fetch });
  await assert.rejects(flow.done, (error) => {
    assert.equal(error.code, 'NO_OWNERSHIP');
    return true;
  });
});

test('maps authorization_declined to AUTH_DECLINED', async () => {
  const mock = mockFetch([DEVICE, { status: 400, body: { error: 'authorization_declined' } }]);
  const flow = await auth.microsoftStart({ appId: 'app-id' }, { ...deps, fetch: mock.fetch });
  await assert.rejects(flow.done, (error) => {
    assert.equal(error.code, 'AUTH_DECLINED');
    return true;
  });
});

test('cancel() rejects the wait with AUTH_DECLINED', async () => {
  const mock = mockFetch([DEVICE]);
  const flow = await auth.microsoftStart({ appId: 'app-id' }, {
    sleep: () => new Promise((resolve) => setTimeout(resolve, 0)),
    fetch: mock.fetch,
  });
  flow.cancel();
  await assert.rejects(flow.done, (error) => {
    assert.equal(error.code, 'AUTH_DECLINED');
    return true;
  });
});

test('missing app id is a readable error, not a request', async () => {
  await assert.rejects(auth.microsoftStart({ appId: '' }, deps), (error) => {
    assert.equal(error.code, 'UNKNOWN');
    assert.match(error.message, /Azure app ID/);
    return true;
  });
});

test('refresh uses the refresh token and returns a new Minecraft session', async () => {
  const mock = mockFetch([
    {
      status: 200,
      body: { access_token: 'new-ms', refresh_token: 'new-refresh', expires_in: 3600 },
    },
    XBL, XSTS, MC, PROFILE,
  ]);
  const result = await auth.refreshMicrosoft({
    appId: 'app-id',
    refreshToken: 'old-refresh',
  }, { ...deps, fetch: mock.fetch });

  assert.equal(result.account.id, 'msa-069a79f4-44e9-4726-a5be-fca90e38aaf5');
  assert.equal(result.tokens.accessToken, 'mc-access');
  assert.equal(result.tokens.refreshToken, 'new-refresh');
  assert.match(String(mock.calls[0].init.body), /grant_type=refresh_token/);
  assert.match(String(mock.calls[0].init.body), /refresh_token=old-refresh/);
});

test('failed refresh is AUTH_EXPIRED', async () => {
  const mock = mockFetch([{ status: 400, body: { error: 'invalid_grant' } }]);
  await assert.rejects(auth.refreshMicrosoft({
    appId: 'app-id',
    refreshToken: 'old',
  }, { ...deps, fetch: mock.fetch }), (error) => {
    assert.equal(error.code, 'AUTH_EXPIRED');
    assert.match(error.message, /Sign in again/);
    return true;
  });
});
