'use strict';

/**
 * Makes the git tag the single source of truth for every version number.
 *
 * Usage:
 *   node launcher-app/scripts/sync-version.js          # rewrite files from the tag
 *   node launcher-app/scripts/sync-version.js --check  # fail if files drift from the tag
 *
 * The release workflow runs this after checkout, so the tagged commit's
 * Gradle jars, package.json, launcher user agent and Java mod version all
 * carry the same version. Outside a release tag the stored values are kept.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');

function normalize(raw) {
  const text = String(raw || '').trim().replace(/^refs\/tags\//, '').replace(/^v/i, '');
  return /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(text) ? text : null;
}

function tagVersion() {
  const env = normalize(process.env.DRAGCLIENT_VERSION || process.env.GITHUB_REF_NAME);
  if (env) return env;
  try {
    const tag = execFileSync('git', ['describe', '--tags', '--exact-match', 'HEAD'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return normalize(tag);
  } catch (_) {
    return null;
  }
}

function read(relative) {
  // Windows checkouts can turn LF into CRLF; normalize so the patterns below match.
  return fs.readFileSync(path.join(ROOT, relative), 'utf8').replace(/\r\n/g, '\n');
}

function write(relative, text) {
  fs.writeFileSync(path.join(ROOT, relative), text, 'utf8');
}

function replaceOnce(text, pattern, replacement, label) {
  if (!pattern.test(text)) throw new Error(`Could not find ${label} to update`);
  return text.replace(pattern, replacement);
}

function targets(version) {
  const gradleProps = replaceOnce(
    read('gradle.properties'),
    /^mod_version=.*$/m,
    `mod_version=${version}`,
    'mod_version in gradle.properties',
  );
  const pkg = JSON.parse(read('launcher-app/package.json'));
  pkg.version = version;
  let lockText = read('launcher-app/package-lock.json');
  lockText = replaceOnce(lockText, /(\n  "version": ")[^"]*(")/, `$1${version}$2`, 'top-level version in package-lock.json');
  lockText = replaceOnce(
    lockText,
    /(\n    "": \{\n      "name": "dragclient-launcher",\n      "version": ")[^"]*(")/,
    `$1${version}$2`,
    'root package version in package-lock.json',
  );
  const java = replaceOnce(
    read('core/src/main/java/dev/dragclient/core/DragClient.java'),
    /(public static final String VERSION = ")[^"]*(";)/,
    `$1${version}$2`,
    'DragClient.VERSION',
  );
  const cargo = replaceOnce(
    read('launcher-app/src-tauri/Cargo.toml'),
    /^version = "[^"]*"$/m,
    `version = "${version}"`,
    'package version in src-tauri/Cargo.toml',
  );
  const cargoCore = replaceOnce(
    read('launcher-app/launcher-core/Cargo.toml'),
    /^version = "[^"]*"$/m,
    `version = "${version}"`,
    'package version in launcher-core/Cargo.toml',
  );
  const tauriConf = JSON.parse(read('launcher-app/src-tauri/tauri.conf.json'));
  tauriConf.version = version;
  return {
    'gradle.properties': gradleProps,
    'launcher-app/package.json': `${JSON.stringify(pkg, null, 2)}\n`,
    'launcher-app/package-lock.json': lockText,
    'launcher-app/src-tauri/Cargo.toml': cargo,
    'launcher-app/launcher-core/Cargo.toml': cargoCore,
    'launcher-app/src-tauri/tauri.conf.json': `${JSON.stringify(tauriConf, null, 2)}\n`,
    'core/src/main/java/dev/dragclient/core/DragClient.java': java,
  };
}

function main() {
  const check = process.argv.includes('--check');
  const version = tagVersion();
  if (!version) {
    if (check) {
      const pkg = JSON.parse(read('launcher-app/package.json'));
      const gradle = read('gradle.properties').match(/^mod_version=(.*)$/m);
      const java = read('core/src/main/java/dev/dragclient/core/DragClient.java').match(/VERSION = "([^"]*)"/);
      const cargo = read('launcher-app/src-tauri/Cargo.toml').match(/^version = "([^"]*)"/m);
      const cargoCore = read('launcher-app/launcher-core/Cargo.toml').match(/^version = "([^"]*)"/m);
      const tauriConf = JSON.parse(read('launcher-app/src-tauri/tauri.conf.json'));
      const values = [
        pkg.version,
        gradle && gradle[1].trim(),
        java && java[1],
        cargo && cargo[1],
        cargoCore && cargoCore[1],
        tauriConf.version,
      ];
      if (new Set(values).size !== 1) {
        console.error(`Version mismatch (no release tag): ${values.join(', ')}`);
        process.exit(1);
      }
      console.log(`No release tag; versions agree at ${values[0]}`);
      return;
    }
    console.log('No release tag; leaving stored versions unchanged');
    return;
  }
  const files = targets(version);
  let stale = 0;
  for (const [relative, next] of Object.entries(files)) {
    const current = read(relative);
    if (current === next) continue;
    if (check) {
      console.error(`${relative} is not at ${version}`);
      stale += 1;
    } else {
      write(relative, next);
      console.log(`Updated ${relative} to ${version}`);
    }
  }
  if (stale) process.exit(1);
  if (check) console.log(`Versions match tag ${version}`);
  else console.log(`Version set to ${version} from tag`);
}

if (require.main === module) main();

module.exports = { normalize, tagVersion, targets };
