'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { StringDecoder } = require('string_decoder');

const util = require('./util');
const { version } = require('./version');
const { paths } = require('./state');

const LAUNCHER_VERSION = version();
const MAX_LOG_BYTES = 8 * 1024 * 1024;

function substitute(value, vars) {
  return String(value).replace(/\$\{([a-zA-Z_]+)\}/g, (match, key) => (
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
  ));
}

function expand(list, vars, features) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    if (typeof item === 'string') {
      out.push(substitute(item, vars));
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    // Small local duplicate of versions.allowed to keep this module pure/testable.
    let matched = true;
    if (Array.isArray(item.rules) && item.rules.length) {
      let result = false;
      for (const rule of item.rules) {
        let ok = true;
        if (rule.os) {
          if (rule.os.name && rule.os.name !== util.osName()) ok = false;
          if (ok && rule.os.arch) {
            const actual = util.archName();
            ok = rule.os.arch === 'x86' ? actual === 'x86' : actual === String(rule.os.arch);
          }
        }
        if (ok && rule.features) {
          for (const key of Object.keys(rule.features)) {
            if (Boolean(features && features[key]) !== Boolean(rule.features[key])) ok = false;
          }
        }
        if (ok) result = rule.action === 'allow';
      }
      matched = result;
    }
    if (!matched) continue;
    if (Array.isArray(item.value)) {
      for (const value of item.value) out.push(substitute(value, vars));
    } else if (item.value != null) {
      out.push(substitute(item.value, vars));
    }
  }
  return out;
}

/** group:artifact[:classifier] of a libraries/<path> file, for de-duplication. */
function artifactKey(file, librariesDir) {
  const relative = path.relative(librariesDir, file);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return path.resolve(file);
  const parts = relative.replace(/\\/g, '/').split('/');
  if (parts.length < 4) return relative.replace(/\\/g, '/');
  const version = parts[parts.length - 2];
  const artifact = parts[parts.length - 3];
  const group = parts.slice(0, parts.length - 3).join('.');
  const base = parts[parts.length - 1].replace(/\.jar$/, '');
  const prefix = `${artifact}-${version}-`;
  const classifier = base.startsWith(prefix) ? base.slice(prefix.length) : '';
  return `${group}:${artifact}${classifier ? `:${classifier}` : ''}`;
}

function mergeClasspath(loaderLibraries, vanillaLibraries, clientJar, librariesDir) {
  const seen = new Set();
  const merged = [];
  for (const file of (loaderLibraries || [])) {
    const key = artifactKey(file, librariesDir);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(path.resolve(file));
    }
  }
  for (const file of (vanillaLibraries || [])) {
    const key = artifactKey(file, librariesDir);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(path.resolve(file));
    }
  }
  if (clientJar) merged.push(path.resolve(clientJar));
  return merged;
}

/**
 * Builds the full Java command line from a version JSON + Legacy Fabric
 * profile. Pure: no filesystem access, so unit tests can cover the legacy
 * `minecraftArguments` substitution without a real install.
 */
function buildCommand(context) {
  const ctx = context || {};
  const json = ctx.versionJson || {};
  const loader = ctx.loader || null;
  const account = ctx.account || {};
  const p = paths();
  const librariesDir = ctx.librariesDir || p.libraries;
  const gameDir = path.resolve(ctx.gameDir || p.instance);
  const clientData = path.resolve(ctx.clientData || p.clientData);
  const nativesDir = path.resolve(ctx.nativesDir || p.natives);
  const assetsRoot = path.resolve(ctx.assetsRoot || p.assets);
  const assetsIndex = ctx.assetsIndex || json.assets || json.id;
  const memoryMb = Math.max(512, Number(ctx.memoryMb) || 3072);

  const classpath = mergeClasspath(loader && loader.libraries, ctx.vanillaClasspath, ctx.clientJar, librariesDir);
  const cp = classpath.join(path.delimiter);

  const vars = {
    auth_player_name: account.name || 'Player',
    version_name: json.id || '1.8.9',
    game_directory: gameDir,
    assets_root: assetsRoot,
    game_assets: assetsRoot,
    assets_index_name: assetsIndex,
    auth_uuid: util.undashUuid(account.uuid || ''),
    auth_access_token: account.accessToken || '0',
    auth_session: account.accessToken || '0',
    user_type: account.type === 'microsoft' ? 'msa' : 'legacy',
    version_type: 'Drag Client',
    user_properties: '{}',
    natives_directory: nativesDir,
    launcher_name: 'dragclient-launcher',
    launcher_version: LAUNCHER_VERSION,
    classpath: cp,
    classpath_separator: path.delimiter,
    library_directory: librariesDir,
    clientid: '',
    auth_xuid: '',
    resolution_width: String(ctx.width || 854),
    resolution_height: String(ctx.height || 480),
  };
  const features = {
    is_demo_user: false,
    has_custom_resolution: Boolean(ctx.width && ctx.height),
    has_quick_plays_support: false,
    is_quick_play_singleplayer: false,
    is_quick_play_multiplayer: false,
    is_quick_play_realms: false,
  };

  const jvmArgs = [
    `-Xmx${memoryMb}M`,
    `-Xms${Math.min(memoryMb, 1024)}M`,
    '-XX:+UnlockExperimentalVMOptions',
    '-XX:+UseG1GC',
    '-XX:G1NewSizePercent=20',
    '-XX:G1ReservePercent=20',
    '-XX:MaxGCPauseMillis=50',
    '-XX:G1HeapRegionSize=32M',
    `-Djava.library.path=${nativesDir}`,
    '-Dfile.encoding=UTF-8',
    `-Ddragclient.dataDir=${clientData}`,
    `-Dcoolclient.dataDir=${clientData}`,
  ];
  if (ctx.loggingArg) jvmArgs.push(ctx.loggingArg);

  let jsonJvm = [];
  if (json.arguments && Array.isArray(json.arguments.jvm)) {
    jsonJvm = expand(json.arguments.jvm, vars, features);
    jvmArgs.push(...jsonJvm);
  }
  const hasClasspath = jsonJvm.some((arg) => arg === '-cp' || arg === '-classpath') || jsonJvm.includes(cp);
  if (!hasClasspath) jvmArgs.push('-cp', cp);

  if (loader && Array.isArray(loader.jvmArgs)) {
    jvmArgs.push(...expand(loader.jvmArgs, vars, features));
  }
  for (const extra of (ctx.extraJvmArgs || [])) jvmArgs.push(extra);

  let gameArgs = [];
  if (json.arguments && Array.isArray(json.arguments.game)) {
    gameArgs = expand(json.arguments.game, vars, features);
  } else if (typeof json.minecraftArguments === 'string') {
    gameArgs = json.minecraftArguments.split(/\s+/).filter(Boolean).map((arg) => substitute(arg, vars));
  }
  if (loader && Array.isArray(loader.gameArgs)) {
    gameArgs.push(...expand(loader.gameArgs, vars, features));
  }

  const mainClass = (loader && loader.mainClass) || json.mainClass || 'net.minecraft.client.main.Main';
  const javaPath = ctx.javaPath || 'java';
  const command = [javaPath, ...jvmArgs, mainClass, ...gameArgs];

  return {
    command,
    javaPath,
    jvmArgs,
    gameArgs,
    mainClass,
    classpath,
    vars,
    cwd: gameDir,
    memoryMb,
  };
}

/** Replaces every occurrence of a secret with asterisks. */
function redactText(text, secrets) {
  let output = String(text);
  for (const secret of (secrets || [])) {
    const value = secret == null ? '' : String(secret);
    if (value.length < 4) continue;
    output = output.split(value).join('********');
  }
  return output;
}

/** Args with the session token masked; safe to write to launcher.log. */
function redactArgs(args, token) {
  const secrets = token && token !== '0' ? [token] : [];
  return args.map((arg) => redactText(arg, secrets));
}

const EVENT_ATTR = /(logger|timestamp|level|thread)="([^"]*)"/g;
const CDATA = /<log4j:(Message|Throwable)><!\[CDATA\[([\s\S]*?)]]><\/log4j:\1>/g;

/** Turns 1.8.9's XMLLayout events into readable one-or-more-line messages. */
function formatEvent(xml) {
  const attrs = {};
  EVENT_ATTR.lastIndex = 0;
  let match;
  while ((match = EVENT_ATTR.exec(xml))) attrs[match[1]] = match[2];
  let prefix = '';
  if (attrs.timestamp) {
    const date = new Date(Number(attrs.timestamp));
    if (!Number.isNaN(date.getTime())) prefix += `[${date.toTimeString().slice(0, 8)}] `;
  }
  prefix += `[${attrs.thread || '?'}/${attrs.level || 'INFO'}] `;
  if (attrs.logger) prefix += `(${attrs.logger.slice(attrs.logger.lastIndexOf('.') + 1)}) `;
  const messages = [];
  CDATA.lastIndex = 0;
  while ((match = CDATA.exec(xml))) messages.push(match[2].trim());
  return messages.length ? messages.map((message) => prefix + message).join('\n') : prefix.trim();
}

function rotateLog(file) {
  try {
    if (fs.statSync(file).size > MAX_LOG_BYTES) {
      const backup = `${file}.1`;
      try { fs.unlinkSync(backup); } catch (_) { /* ignore */ }
      fs.renameSync(file, backup);
    }
  } catch (_) {
    // no previous log
  }
}

function createLogWriter(file, onLog, secrets) {
  util.mkdirp(path.dirname(file));
  rotateLog(file);
  const stream = fs.createWriteStream(file, { flags: 'a' });
  const secretList = (secrets || []).filter((secret) => secret && String(secret) !== '0');
  let pending = '';
  let event = null;

  function emit(line) {
    if (!line) return;
    const safe = redactText(line, secretList);
    try { stream.write(`${safe}\n`); } catch (_) { /* ignore */ }
    if (typeof onLog === 'function') {
      try { onLog(safe); } catch (_) { /* UI callback must not break the game */ }
    }
  }

  function handleLine(line) {
    const trimmed = line.trim();
    if (event == null && trimmed.startsWith('<log4j:Event')) event = [];
    if (event != null) {
      event.push(line);
      if (line.includes('</log4j:Event>')) {
        const formatted = formatEvent(event.join('\n'));
        event = null;
        for (const part of formatted.split('\n')) emit(part);
      }
      return;
    }
    emit(line);
  }

  return {
    write(chunk) {
      pending += chunk;
      let index;
      while ((index = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, index).replace(/\r$/, '');
        pending = pending.slice(index + 1);
        handleLine(line);
      }
    },
    close() {
      if (pending) {
        handleLine(pending.replace(/\r$/, ''));
        pending = '';
      }
      try { stream.end(); } catch (_) { /* ignore */ }
    },
  };
}

/**
 * Spawns the game detached, streams stdout/stderr to the instance log and
 * returns { pid, process }. The caller owns the process handle.
 */
async function launchGame(options) {
  const opts = options || {};
  const p = paths();
  const gameDir = path.resolve(opts.cwd || p.instance);
  util.mkdirp(gameDir);
  util.mkdirp(path.join(gameDir, 'mods'));
  util.mkdirp(path.join(gameDir, 'logs'));
  util.mkdirp(opts.clientData || p.clientData);

  const writer = createLogWriter(p.gameLog, opts.onLog, [opts.accessToken, opts.refreshToken]);
  const child = spawn(opts.javaPath, opts.args, {
    cwd: gameDir,
    detached: true,
    windowsHide: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });

  const outDecoder = new StringDecoder('utf8');
  const errDecoder = new StringDecoder('utf8');
  if (child.stdout) child.stdout.on('data', (chunk) => writer.write(outDecoder.write(chunk)));
  if (child.stderr) child.stderr.on('data', (chunk) => writer.write(errDecoder.write(chunk)));
  if (child.stdout) child.stdout.on('end', () => writer.write(outDecoder.end()));
  if (child.stderr) child.stderr.on('end', () => writer.write(errDecoder.end()));

  child.on('error', (error) => {
    writer.write(`[launcher] Could not start Java: ${error.message}`);
    writer.close();
    if (typeof opts.onExit === 'function') opts.onExit(null, error);
  });
  child.on('exit', (code, signal) => {
    writer.close();
    if (typeof opts.onExit === 'function') opts.onExit(code, signal);
  });

  return { pid: child.pid, process: child };
}

module.exports = {
  LAUNCHER_VERSION,
  buildCommand,
  mergeClasspath,
  artifactKey,
  substitute,
  expand,
  redactText,
  redactArgs,
  formatEvent,
  createLogWriter,
  launchGame,
};
