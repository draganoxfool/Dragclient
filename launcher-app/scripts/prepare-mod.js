'use strict';

/**
 * Copies the built Drag Client mod jar and app icon into launcher-app/build,
 * where electron-builder picks them up as resources.
 *
 * Run after `gradlew :platform:v1_8_9:build`:
 *   node scripts/prepare-mod.js
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const LIB_DIR = path.join(ROOT, 'platform', 'v1_8_9', 'build', 'libs');
const OUT_DIR = path.join(__dirname, '..', 'build');

function newestJar() {
  let names = [];
  try {
    names = fs.readdirSync(LIB_DIR);
  } catch (_) {
    return null;
  }
  const jars = names.filter((name) => /^dragclient-.*\.jar$/.test(name));
  const version = require('../package.json').version;
  // Prefer the jar for this launcher version so an old build cannot sneak in.
  const match = jars.find((name) => name.endsWith(`-${version}.jar`));
  if (match) return path.join(LIB_DIR, match);
  const sorted = jars
    .map((name) => path.join(LIB_DIR, name))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return sorted[0] || null;
}

function main() {
  const jar = newestJar();
  if (!jar) {
    console.error('No dragclient jar found. Run:');
    console.error('  gradlew :platform:v1_8_9:build');
    process.exit(1);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.copyFileSync(jar, path.join(OUT_DIR, 'dragclient.jar'));

  const icon = path.join(ROOT, 'icon.ico');
  if (fs.existsSync(icon)) fs.copyFileSync(icon, path.join(OUT_DIR, 'icon.ico'));

  console.log(`Prepared ${path.relative(process.cwd(), jar)} as build/dragclient.jar`);
}

main();
