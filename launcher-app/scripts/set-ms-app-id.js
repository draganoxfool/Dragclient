'use strict';

/** Writes launcher-app/ms-default.js from the MS_APP_ID release secret. */

const fs = require('node:fs');
const path = require('node:path');

const id = (process.env.MS_APP_ID || '').trim();
if (!id) {
  console.log('No MS_APP_ID secret; keeping the app ID in ms-default.js');
  process.exit(0);
}
if (!/^[0-9a-fA-F-]{36}$/.test(id)) {
  console.error('MS_APP_ID secret is not a valid application ID');
  process.exit(1);
}

const file = path.join(__dirname, '..', 'ms-default.js');
const text = `'use strict';\n\n// Generated from the MS_APP_ID repository secret.\nmodule.exports = { appId: ${JSON.stringify(id)} };\n`;
fs.writeFileSync(file, text, 'utf8');
console.log('Bundled Microsoft app ID');
