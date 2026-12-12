'use strict';

const http = require('./http');
const util = require('./util');
const { CoreError } = require('./errors');

const OAUTH = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const SCOPE = 'XboxLive.signin offline_access';

const NOT_APPROVED_MESSAGE = "This Microsoft app isn't approved for Minecraft yet. Request approval at aka.ms/mce-reviewappid, or use an offline account.";
const NO_OWNERSHIP_MESSAGE = 'This Microsoft account does not own Minecraft: Java Edition. Use an account that owns the game, or use an offline account.';
const DECLINED_MESSAGE = 'Microsoft sign-in was cancelled. You can try again, or use an offline account.';
const EXPIRED_MESSAGE = 'Your Microsoft session expired. Sign in again to play online.';

function dashUuid(raw) {
  const value = String(raw || '').replace(/-/g, '').toLowerCase();
  if (value.length !== 32) return String(raw || '');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

async function bodyOf(response) {
  return http.responseJson(response);
}

function depsOf(deps) {
  return {
    fetch: (deps && deps.fetch) || globalThis.fetch,
    sleep: (deps && deps.sleep) || util.sleep,
  };
}

function xstsMessage(code) {
  const value = Number(code);
  if (value === 2148916233) return 'This Microsoft account has no Xbox profile. Sign in at minecraft.net once, then try again.';
  if (value === 2148916235) return 'Xbox Live is not available in your country.';
  if (value === 2148916236 || value === 2148916237) return 'This account needs adult verification before it can play Minecraft.';
  if (value === 2148916238) return 'This is a child account. An adult must add it to a Microsoft Family first.';
  return 'Xbox Live sign-in failed. Try again, or use an offline account.';
}

/** Runs the Xbox Live -> XSTS -> Minecraft chain for an OAuth access token. */
async function loginToMinecraft(msToken, msResponse, deps) {
  const { fetch } = depsOf(deps);

  const xblResponse = await http.postJson('https://user.auth.xboxlive.com/user/authenticate', {
    Properties: {
      AuthMethod: 'RPS',
      SiteName: 'user.auth.xboxlive.com',
      RpsTicket: `d=${msToken}`,
    },
    RelyingParty: 'http://auth.xboxlive.com',
    TokenType: 'JWT',
  }, { fetch, retries: 2 });

  if (xblResponse.status !== 200) {
    if (xblResponse.status === 401) {
      throw new CoreError('AUTH_EXPIRED', 'Xbox Live rejected this Microsoft session. Sign in again.');
    }
    throw new CoreError('UNKNOWN', 'Xbox Live sign-in failed. Try again, or use an offline account.');
  }
  const xbl = await bodyOf(xblResponse);
  const claims = (xbl.DisplayClaims && xbl.DisplayClaims.xui && xbl.DisplayClaims.xui[0]) || null;
  if (!xbl.Token || !claims || !claims.uhs) {
    throw new CoreError('UNKNOWN', 'Xbox Live returned an incomplete sign-in response. Try again.');
  }

  const xstsResponse = await http.postJson('https://xsts.auth.xboxlive.com/xsts/authorize', {
    Properties: {
      SandboxId: 'RETAIL',
      UserTokens: [xbl.Token],
    },
    RelyingParty: 'rp://api.minecraftservices.com/',
    TokenType: 'JWT',
  }, { fetch, retries: 2 });

  if (xstsResponse.status !== 200) {
    const body = await bodyOf(xstsResponse);
    throw new CoreError('UNKNOWN', xstsMessage(body.XErr));
  }
  const xsts = await bodyOf(xstsResponse);
  if (!xsts.Token) throw new CoreError('UNKNOWN', 'Xbox Live returned an incomplete sign-in response. Try again.');

  const loginResponse = await http.postJson('https://api.minecraftservices.com/authentication/login_with_xbox', {
    identityToken: `XBL3.0 x=${claims.uhs};${xsts.Token}`,
  }, { fetch, retries: 2 });

  if (loginResponse.status === 403 || loginResponse.status === 401) {
    throw new CoreError('NOT_APPROVED', NOT_APPROVED_MESSAGE);
  }
  if (loginResponse.status === 429) {
    throw new CoreError('NETWORK', 'Minecraft is rate-limiting sign-in right now. Wait a minute and try again.');
  }
  if (loginResponse.status !== 200) {
    throw new CoreError('UNKNOWN', `Minecraft sign-in failed (HTTP ${loginResponse.status}). Try again, or use an offline account.`);
  }
  const minecraft = await bodyOf(loginResponse);
  if (!minecraft.access_token) {
    throw new CoreError('UNKNOWN', 'Minecraft did not return a session. Try again.');
  }

  const profileResponse = await http.request('https://api.minecraftservices.com/minecraft/profile', {
    method: 'GET',
    headers: { Authorization: `Bearer ${minecraft.access_token}` },
    fetch,
    retries: 2,
  });
  if (profileResponse.status === 404) throw new CoreError('NO_OWNERSHIP', NO_OWNERSHIP_MESSAGE);
  if (profileResponse.status !== 200) {
    throw new CoreError('UNKNOWN', `Could not read your Minecraft profile (HTTP ${profileResponse.status}). Try again.`);
  }
  const profile = await bodyOf(profileResponse);
  if (!profile.id || !profile.name) {
    throw new CoreError('UNKNOWN', 'Minecraft returned an incomplete profile. Try again.');
  }

  const uuid = dashUuid(profile.id);
  return {
    account: {
      id: `msa-${uuid}`,
      type: 'microsoft',
      name: String(profile.name),
      uuid,
    },
    tokens: {
      accessToken: minecraft.access_token,
      refreshToken: (msResponse && msResponse.refresh_token) || null,
      expiresAt: Date.now() + (Number(minecraft.expires_in) || 86400) * 1000,
    },
  };
}

async function requestDeviceCode(appId, deps) {
  const { fetch } = depsOf(deps);
  const response = await http.postForm(`${OAUTH}/devicecode`, {
    client_id: appId,
    scope: SCOPE,
  }, { fetch, retries: 2 });
  const body = await bodyOf(response);
  if (response.status !== 200) {
    throw new CoreError('UNKNOWN', 'Microsoft refused the sign-in request. Check the Microsoft app ID in Settings, then try again.');
  }
  if (!body.device_code || !body.user_code) {
    throw new CoreError('UNKNOWN', 'Microsoft returned an incomplete sign-in code. Try again.');
  }
  return body;
}

async function pollForToken(appId, device, deps, isCancelled) {
  const { fetch, sleep } = depsOf(deps);
  const deadline = Date.now() + (Number(device.expires_in) || 900) * 1000;
  let interval = Math.max(1, Number(device.interval) || 5) * 1000;

  while (Date.now() < deadline) {
    if (isCancelled()) throw new CoreError('AUTH_DECLINED', DECLINED_MESSAGE);
    await sleep(interval);
    if (isCancelled()) throw new CoreError('AUTH_DECLINED', DECLINED_MESSAGE);

    const response = await http.postForm(`${OAUTH}/token`, {
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      client_id: appId,
      device_code: device.device_code,
    }, { fetch, retries: 2 });
    const body = await bodyOf(response);

    if (response.status === 200 && body.access_token) {
      return loginToMinecraft(body.access_token, body, deps);
    }
    if (body.error === 'authorization_pending') continue;
    if (body.error === 'slow_down') {
      interval += 5000;
      continue;
    }
    if (body.error === 'authorization_declined' || body.error === 'access_denied') {
      throw new CoreError('AUTH_DECLINED', DECLINED_MESSAGE);
    }
    if (body.error === 'expired_token') {
      throw new CoreError('AUTH_EXPIRED', 'The Microsoft sign-in code expired. Start sign-in again.');
    }
    throw new CoreError('UNKNOWN', 'Microsoft sign-in failed. Try again, or use an offline account.');
  }
  throw new CoreError('AUTH_EXPIRED', 'The Microsoft sign-in code expired. Start sign-in again.');
}

/**
 * Starts Microsoft's device-code flow. The returned `done` promise resolves to
 * the public Account shape (never tokens); `cancel()` aborts the wait.
 */
async function microsoftStart(options, deps) {
  const appId = options && options.appId ? String(options.appId).trim() : '';
  if (!appId) {
    throw new CoreError('UNKNOWN', 'Microsoft sign-in needs an Azure app ID. Add one in Settings, or use an offline account.');
  }

  const device = await requestDeviceCode(appId, deps);
  let cancelled = false;
  const done = pollForToken(appId, device, deps, () => cancelled);

  return {
    userCode: String(device.user_code),
    verificationUri: String(device.verification_uri || 'https://www.microsoft.com/link'),
    expiresIn: Number(device.expires_in) || 900,
    done,
    cancel() {
      cancelled = true;
    },
  };
}

 /** Refreshes an expired Microsoft session through the OAuth refresh token. */
async function refreshMicrosoft(options, deps) {
  const appId = options && options.appId ? String(options.appId).trim() : '';
  const refreshToken = options && options.refreshToken ? String(options.refreshToken) : '';
  if (!appId || !refreshToken) {
    throw new CoreError('AUTH_EXPIRED', EXPIRED_MESSAGE);
  }
  const { fetch } = depsOf(deps);
  const response = await http.postForm(`${OAUTH}/token`, {
    grant_type: 'refresh_token',
    client_id: appId,
    refresh_token: refreshToken,
    scope: SCOPE,
  }, { fetch, retries: 2 });
  const body = await bodyOf(response);
  if (response.status !== 200 || !body.access_token) {
    throw new CoreError('AUTH_EXPIRED', EXPIRED_MESSAGE);
  }
  return loginToMinecraft(body.access_token, body, deps);
}

module.exports = {
  OAUTH,
  SCOPE,
  NOT_APPROVED_MESSAGE,
  NO_OWNERSHIP_MESSAGE,
  DECLINED_MESSAGE,
  EXPIRED_MESSAGE,
  microsoftStart,
  refreshMicrosoft,
  loginToMinecraft,
  dashUuid,
};
