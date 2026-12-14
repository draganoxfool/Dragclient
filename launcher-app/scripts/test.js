'use strict';

/** Runs every core test file with the Node test runner. Works on every OS. */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const DIR = path.resolve(__dirname, '..', 'core', 'test');
const files = fs
  .readdirSync(DIR)
  .filter((name) => name.endsWith('.test.js'))
  .sort()
  .map((name) => path.join(DIR, name));

if (!files.length) {
  console.error(`No test files in ${DIR}`);
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(result.status === null ? 1 : result.status);
