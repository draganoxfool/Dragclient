'use strict';

/**
 * Launcher version shared by the HTTP user agent and the game's
 * launcher_version argument. The release workflow syncs package.json from the
 * git tag, so there is no second hardcoded copy to drift.
 */

const pkg = require('../package.json');

function normalizeTag(raw) {
  const text = String(raw || '').trim().replace(/^refs\/tags\//, '').replace(/^v/i, '');
  return /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(text) ? text : null;
}

function version() {
  const fromEnv = normalizeTag(process.env.DRAGCLIENT_VERSION || process.env.GITHUB_REF_NAME);
  return fromEnv || pkg.version;
}

module.exports = { version, USER_AGENT: `DragClientLauncher/${version()}` };
