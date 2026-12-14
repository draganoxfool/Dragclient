'use strict';

const stateModule = require('./lib/state');
const { CoreError, isCoreError } = require('./lib/errors');
const versions = require('./lib/versions');
const java = require('./lib/java');
const fabric = require('./lib/fabric');
const launch = require('./lib/launch');
const accountsLib = require('./lib/accounts');
const auth = require('./lib/auth');
const modsLib = require('./lib/mods');
const externalModsLib = require('./lib/external-mods');
const cosmeticsLib = require('./lib/cosmetics');
const releasesLib = require('./lib/releases');
const util = require('./lib/util');

const VERSION = '1.8.9';

function noop() {}

function getStore() {
  const current = stateModule.state;
  if (!current.dataDir) stateModule.init();
  if (!current.accounts) current.accounts = new accountsLib.AccountStore(current.dataDir);
  return current.accounts;
}

function progressReporter(onProgress) {
  if (typeof onProgress !== 'function') return noop;
  return (event) => {
    try {
      onProgress({
        stage: event.stage,
        percent: util.clampPercent(event.percent),
        text: String(event.text || ''),
      });
    } catch (_) {
      // UI callback errors must not break installation.
    }
  };
}

function statusReporter(onStatus) {
  if (typeof onStatus !== 'function') return noop;
  return (nextState, text) => {
    try {
      onStatus({ state: nextState, text: String(text || '') });
    } catch (_) {
      // UI callback errors must not break installation.
    }
  };
}

function stageReporter(onProgress) {
  const report = progressReporter(onProgress);
  return (stage, percent, text) => report({ stage, percent, text });
}

async function install(options) {
  const opts = options || {};
  const version = String(opts.version || VERSION);
  if (version !== VERSION) {
    throw new CoreError('UNKNOWN', `Drag Client only supports Minecraft ${VERSION}; ${version} is not implemented.`);
  }
  const report = stageReporter(opts.onProgress);

  const vanilla = await versions.installVanilla(version, report, opts);
  const component = (vanilla.json.javaVersion && vanilla.json.javaVersion.component) || 'jre-legacy';
  const javaPath = await java.ensureJava({
    javaPath: opts.javaPath,
    component,
    onProgress: report,
  });
  const loader = await fabric.installLoader(version, report);

  return {
    version,
    javaPath,
    javaComponent: component,
    clientJar: vanilla.clientJar,
    mainClass: loader.mainClass,
    loaderVersion: loader.loaderVersion,
    libraries: loader.libraries.length + vanilla.classpath.length,
    assetsIndex: vanilla.assetIndex,
    vanilla,
    loader,
  };
}

function emitStatus(status, nextState, text) {
  status(nextState, text);
}

async function play(options) {
  const opts = options || {};
  const report = progressReporter(opts.onProgress);
  const status = statusReporter(opts.onStatus);
  const version = VERSION;

  try {
    stateModule.migrateLegacyClientData();
    emitStatus(status, 'installing', `Preparing Minecraft ${version}`);

    const store = getStore();
    const requestedId = opts.accountId;
    const selected = requestedId
      ? store.getForLaunch(requestedId)
      : (() => {
        const active = store.active();
        if (!active) throw new CoreError('UNKNOWN', 'No account is selected. Add an offline account or sign in with Microsoft first.');
        return store.getForLaunch(active.id);
      })();

    if (selected.type === 'microsoft') {
      const remaining = Number(selected.expiresAt) - Date.now();
      if (!selected.expiresAt || remaining < 5 * 60 * 1000) {
        const appId = opts.appId || selected.appId;
        report({ stage: 'launch', percent: 0, text: 'Refreshing Microsoft session' });
        const refreshed = await auth.refreshMicrosoft({ appId, refreshToken: selected.refreshToken });
        store.updateTokens(selected.id, refreshed.tokens, appId || null);
        selected.accessToken = refreshed.tokens.accessToken;
        selected.expiresAt = refreshed.tokens.expiresAt;
        selected.name = refreshed.account.name;
        selected.uuid = refreshed.account.uuid;
      }
    }

    const installed = await install({
      version,
      javaPath: opts.javaPath,
      onProgress: opts.onProgress,
      assetConcurrency: opts.assetConcurrency,
    });

    if (opts.modJarPath) {
      report({ stage: 'mod', percent: 0, text: 'Syncing Drag Client jar' });
      await modsLib.sync(opts.modJarPath);
      report({ stage: 'mod', percent: 100, text: 'Drag Client jar ready' });
    }

    // Safe mode moves optional third-party jars aside; restore() runs on exit.
    if (!opts.dryRun) externalModsLib.prepareLaunch();

    const memoryMb = Math.max(512, Number(opts.memoryMb) || 3072);
    const built = launch.buildCommand({
      versionJson: installed.vanilla.json,
      loader: installed.loader,
      clientJar: installed.vanilla.clientJar,
      vanillaClasspath: installed.vanilla.classpath,
      nativesDir: installed.vanilla.nativesDir,
      assetsRoot: installed.vanilla.assetsRoot,
      assetsIndex: installed.vanilla.assetIndex,
      gameDir: stateModule.paths().instance,
      clientData: stateModule.paths().clientData,
      javaPath: installed.javaPath,
      memoryMb,
      account: selected,
      loggingArg: installed.vanilla.loggingArg,
      width: opts.width,
      height: opts.height,
      extraJvmArgs: Array.isArray(opts.jvmArgs) ? opts.jvmArgs : [],
    });

    const shown = launch.redactArgs(built.command, selected.accessToken);
    if (!opts.dryRun) stateModule.log(`[core] ${shown.join(' ')}`);

    if (opts.dryRun) {
      emitStatus(status, 'idle', 'Dry run complete');
      return {
        pid: null,
        command: shown,
        rawCommand: built.command,
        javaPath: installed.javaPath,
        mainClass: built.mainClass,
        memoryMb,
      };
    }

    emitStatus(status, 'launching', `Launching Minecraft ${version}`);
    report({ stage: 'launch', percent: 0, text: 'Starting Minecraft' });
    const spawned = await launch.launchGame({
      javaPath: built.javaPath,
      args: built.jvmArgs.concat([built.mainClass], built.gameArgs),
      cwd: built.cwd,
      clientData: stateModule.paths().clientData,
      accessToken: selected.accessToken,
      refreshToken: selected.refreshToken,
      onLog: opts.onLog,
      onExit: (code, signal) => {
        externalModsLib.restore();
        if (code === 0 || code == null) emitStatus(status, 'idle', 'Minecraft closed');
        else emitStatus(status, 'error', `Minecraft closed unexpectedly${signal ? ` (${signal})` : ` (exit code ${code})`}.`);
      },
    });
    stateModule.state.lastProcess = spawned.process;
    report({ stage: 'launch', percent: 100, text: 'Minecraft is running' });
    emitStatus(status, 'playing', `Minecraft ${version} is running`);
    return {
      pid: spawned.pid,
      process: spawned.process,
      command: shown,
      javaPath: installed.javaPath,
      mainClass: built.mainClass,
      memoryMb,
    };
  } catch (error) {
    externalModsLib.restore();
    const coreError = isCoreError(error)
      ? error
      : new CoreError('UNKNOWN', `Minecraft could not start.${error && error.message ? ` ${error.message}` : ''}`, error);
    emitStatus(status, 'error', coreError.message);
    throw coreError;
  }
}

function listAccounts() {
  return getStore().list();
}

function addOffline(name) {
  return getStore().addOffline(name);
}

function removeAccount(id) {
  return getStore().remove(id);
}

function setActiveAccount(id) {
  return getStore().setActive(id);
}

async function microsoftStart(options) {
  const appId = options && options.appId ? String(options.appId).trim() : '';
  const flow = await auth.microsoftStart({ appId }, options && options.deps);
  let settled = false;
  const done = flow.done.then((result) => {
    settled = true;
    const store = getStore();
    return store.upsertMicrosoft(result.account, result.tokens, appId);
  }, (error) => {
    settled = true;
    throw error;
  });
  return {
    userCode: flow.userCode,
    verificationUri: flow.verificationUri,
    expiresIn: flow.expiresIn,
    done,
    cancel() {
      flow.cancel();
    },
    get settled() {
      return settled;
    },
  };
}

function syncMods(jarPath) {
  return modsLib.sync(jarPath);
}

function removeMods() {
  return modsLib.remove();
}

function reinstallMods(jarPath) {
  return modsLib.reinstall(jarPath);
}

const core = {
  VERSION,
  CoreError,
  state: stateModule.state,
  init(options) {
    stateModule.init(options);
    return core;
  },
  install,
  play,
  accounts: {
    list: listAccounts,
    addOffline,
    remove: removeAccount,
    setActive: setActiveAccount,
  },
  auth: {
    microsoftStart,
  },
  releases: releasesLib,
  mods: {
    sync: syncMods,
    remove: removeMods,
    reinstall: reinstallMods,
    gameRunning: () => modsLib.gameRunning(),
    list: () => modsLib.list(),
    toggle: (id, enabled) => modsLib.toggle(id, enabled),
    external: {
      list: () => externalModsLib.list(),
      install: (id, options) => externalModsLib.install(id, options),
      remove: (id) => externalModsLib.remove(id),
      setEnabled: (id, enabled) => externalModsLib.setEnabled(id, enabled),
      safeMode: {
        get: () => externalModsLib.safeMode.get(),
        set: (enabled) => externalModsLib.safeMode.set(enabled),
      },
    },
  },
  cosmetics: {
    list: () => cosmeticsLib.list(),
    equip: (id, equipped) => cosmeticsLib.equip(id, equipped),
  },
  _paths: stateModule.paths,
  _store: getStore,
};

module.exports = core;
module.exports.default = core;
