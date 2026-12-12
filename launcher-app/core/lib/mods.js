'use strict';

const fs = require('fs');
const path = require('path');

const util = require('./util');
const { paths } = require('./state');
const { CoreError } = require('./errors');

const STALE_PATTERN = /^dragclient-.*\.jar$/i;

/**
 * Copies a Drag Client jar into the 1.8.9 mods folder. Existing copies are
 * compared by SHA-256, stale dragclient-*.jar files are removed, and the copy
 * is atomic so the game never sees a half-written mod.
 */
async function sync(jarPath) {
  if (!jarPath) throw new CoreError('UNKNOWN', 'No Drag Client jar was selected. Choose a jar in Settings first.');
  const source = path.resolve(String(jarPath));
  if (!util.exists(source)) throw new CoreError('UNKNOWN', `The Drag Client jar was not found at "${source}".`);

  const p = paths();
  const modsDir = p.mods;
  util.mkdirp(modsDir);

  const base = path.basename(source);
  const destName = STALE_PATTERN.test(base) ? base : 'dragclient-1.8.9.jar';
  const dest = path.join(modsDir, destName);
  const hash = await util.sha256File(source);

  let changed = false;
  if (!util.exists(dest) || (await util.sha256File(dest)) !== hash) {
    const temp = `${dest}.tmp`;
    await fs.promises.copyFile(source, temp);
    try {
      await fs.promises.rename(temp, dest);
    } catch (error) {
      await fs.promises.rm(temp, { force: true });
      throw new CoreError('UNKNOWN', 'The Drag Client jar could not be copied into the mods folder. Close the game and try again.', error);
    }
    changed = true;
  }

  // Remove old copies (including one the user renamed by hand) except the new jar.
  for (const entry of fs.readdirSync(modsDir)) {
    if (!STALE_PATTERN.test(entry)) continue;
    const full = path.join(modsDir, entry);
    if (path.resolve(full) === path.resolve(dest)) continue;
    try { fs.unlinkSync(full); } catch (_) { /* game may have it open */ }
  }

  return { path: dest, changed, sha256: hash };
}

module.exports = { sync, STALE_PATTERN };
