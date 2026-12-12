'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const core = require('../index');
const launch = require('../lib/launch');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dragcore-launch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  core.init({ dataDir: dir });
  return dir;
}

function legacyVersion() {
  return {
    id: '1.8.9',
    mainClass: 'net.minecraft.client.main.Main',
    assets: '1.8',
    assetIndex: { id: '1.8' },
    minecraftArguments: [
      '--username ${auth_player_name}',
      '--version ${version_name}',
      '--gameDir ${game_directory}',
      '--assetsDir ${assets_root}',
      '--assetIndex ${assets_index_name}',
      '--uuid ${auth_uuid}',
      '--accessToken ${auth_access_token}',
      '--userProperties ${user_properties}',
      '--userType ${user_type}',
    ].join(' '),
  };
}

test('legacy 1.8.9 arguments are substituted and loader libraries win', (t) => {
  const dir = tempDir(t);
  const libraries = path.join(dir, 'libraries');
  const loaderJar = path.join(libraries, 'net', 'fabricmc', 'fabric-loader', '0.18.3', 'fabric-loader-0.18.3.jar');
  const loaderAsm = path.join(libraries, 'org', 'ow2', 'asm', 'asm', '9.9', 'asm-9.9.jar');
  const vanillaAsm = path.join(libraries, 'org', 'ow2', 'asm', 'asm', '9.3', 'asm-9.3.jar');
  const lwjgl = path.join(libraries, 'org', 'lwjgl', 'lwjgl', '2.9.3', 'lwjgl-2.9.3.jar');
  const clientJar = path.join(dir, 'versions', '1.8.9', '1.8.9.jar');
  const natives = path.join(dir, 'versions', '1.8.9', 'natives');
  const gameDir = path.join(dir, 'instances', '1.8.9');
  const assets = path.join(dir, 'assets');

  const built = launch.buildCommand({
    versionJson: legacyVersion(),
    loader: {
      mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
      libraries: [loaderJar, loaderAsm],
      jvmArgs: [],
      gameArgs: [],
    },
    clientJar,
    vanillaClasspath: [vanillaAsm, lwjgl],
    nativesDir: natives,
    assetsRoot: assets,
    assetsIndex: '1.8',
    gameDir,
    librariesDir: libraries,
    javaPath: 'java',
    memoryMb: 3072,
    account: {
      name: 'Steve',
      uuid: '5627dd98-e6be-3c21-b8a8-e92344183641',
      accessToken: 'session-token',
      type: 'offline',
    },
  });

  assert.equal(built.mainClass, 'net.fabricmc.loader.impl.launch.knot.KnotClient');
  assert.deepEqual(built.classpath, [loaderJar, loaderAsm, lwjgl, clientJar].map((file) => path.resolve(file)));

  const cpIndex = built.jvmArgs.indexOf('-cp');
  assert.ok(cpIndex >= 0);
  assert.equal(built.jvmArgs[cpIndex + 1], built.classpath.join(path.delimiter));
  assert.equal(built.jvmArgs.filter((arg) => arg === '-cp').length, 1);
  assert.ok(built.jvmArgs.includes('-Xmx3072M'));
  assert.ok(built.jvmArgs.includes('-Xms1024M'));
  assert.ok(built.jvmArgs.includes(`-Djava.library.path=${natives}`));
  assert.ok(built.jvmArgs.includes('-Dfile.encoding=UTF-8'));

  const game = built.gameArgs;
  assert.equal(game[game.indexOf('--username') + 1], 'Steve');
  assert.equal(game[game.indexOf('--version') + 1], '1.8.9');
  assert.equal(game[game.indexOf('--gameDir') + 1], gameDir);
  assert.equal(game[game.indexOf('--assetsDir') + 1], assets);
  assert.equal(game[game.indexOf('--assetIndex') + 1], '1.8');
  assert.equal(game[game.indexOf('--uuid') + 1], '5627dd98e6be3c21b8a8e92344183641');
  assert.equal(game[game.indexOf('--accessToken') + 1], 'session-token');
  assert.equal(game[game.indexOf('--userType') + 1], 'legacy');
  assert.equal(game[game.indexOf('--userProperties') + 1], '{}');

  assert.equal(built.command[0], 'java');
  assert.equal(built.command[built.command.indexOf('net.fabricmc.loader.impl.launch.knot.KnotClient')], 'net.fabricmc.loader.impl.launch.knot.KnotClient');
});

test('Microsoft accounts use userType msa', (t) => {
  tempDir(t);
  const built = launch.buildCommand({
    versionJson: legacyVersion(),
    loader: { mainClass: 'KnotClient', libraries: [], jvmArgs: [], gameArgs: [] },
    clientJar: path.join(t.name, 'client.jar'),
    vanillaClasspath: [],
    account: { name: 'Alex', uuid: '00000000-0000-0000-0000-000000000000', accessToken: 'tok', type: 'microsoft' },
  });
  const game = built.gameArgs;
  assert.equal(game[game.indexOf('--userType') + 1], 'msa');
});

test('modern arguments.jvm supplies its own -cp and rule-gated game args are filtered', (t) => {
  tempDir(t);
  const built = launch.buildCommand({
    versionJson: {
      id: '1.8.9',
      mainClass: 'Main',
      arguments: {
        jvm: ['-Dfoo=${version_name}', '-cp', '${classpath}'],
        game: [
          '--username',
          '${auth_player_name}',
          { rules: [{ action: 'allow', features: { is_demo_user: true } }], value: '--demo' },
        ],
      },
    },
    loader: { mainClass: 'KnotClient', libraries: [], jvmArgs: [], gameArgs: [] },
    clientJar: path.join(t.name, 'client.jar'),
    vanillaClasspath: [],
    account: { name: 'Steve', uuid: '', accessToken: '0', type: 'offline' },
  });
  assert.ok(built.jvmArgs.includes('-Dfoo=1.8.9'));
  assert.equal(built.jvmArgs.filter((arg) => arg === '-cp').length, 1);
  assert.equal(built.gameArgs.includes('--demo'), false);
});

test('redactArgs hides the session token everywhere', () => {
  const args = ['--accessToken', 'secret', '--x', 'prefix-secret-suffix', 'secret'];
  assert.deepEqual(launch.redactArgs(args, 'secret'), ['--accessToken', '********', '--x', 'prefix-********-suffix', '********']);
  assert.deepEqual(launch.redactArgs(['a'], '0'), ['a']);
});

test('redactText removes Microsoft session tokens from game log lines', () => {
  const line = '[Client thread/INFO] Session ID is token:eyJhbGciOiJSUzI1NiJ9.long.token:uuid';
  const safe = launch.redactText(line, ['eyJhbGciOiJSUzI1NiJ9.long.token']);
  assert.equal(safe, '[Client thread/INFO] Session ID is token:********:uuid');
  assert.equal(launch.redactText('token:0:uuid', ['0']), 'token:0:uuid');
});
