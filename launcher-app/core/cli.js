#!/usr/bin/env node
'use strict';

/**
 * Command-line front end for the Drag Client core.
 *
 *   node launcher-app/core/cli.js play --offline Steve
 *   node launcher-app/core/cli.js play --offline Steve --dry-run
 *   node launcher-app/core/cli.js install
 *   node launcher-app/core/cli.js accounts list
 *   node launcher-app/core/cli.js accounts add-offline Alex
 *   node launcher-app/core/cli.js ms-login --app-id <azure-app-id>
 *   node launcher-app/core/cli.js mods sync build/libs/dragclient-1.8.9.jar
 */

const path = require('path');
const core = require('./index');

const DEV_PREFIX = 'devplain:';
/**
 * Dev-only adapter: tokens are base64, NOT encrypted. The Electron app injects
 * safeStorage through core.init({ crypto }). The CLI warns every run.
 */
const devPlaintextCrypto = {
  encrypt(value) {
    return DEV_PREFIX + Buffer.from(String(value), 'utf8').toString('base64');
  },
  decrypt(value) {
    const text = String(value);
    if (!text.startsWith(DEV_PREFIX)) return text;
    return Buffer.from(text.slice(DEV_PREFIX.length), 'base64').toString('utf8');
  },
};

function usage() {
  console.log(`Drag Client core CLI

Usage:
  node launcher-app/core/cli.js <command> [options]

Commands:
  play                     Install (if needed) and launch Minecraft 1.8.9
    --offline <name>       Use or create an offline account
    --account <id>         Use a saved account
    --memory <mb>          Heap size (default 3072)
    --java <path>          Use this java executable
    --mod <jar>            Sync this Drag Client jar into mods/ first
    --dry-run              Print the launch command without starting the game
  install                  Install vanilla 1.8.9, Java 8 and Legacy Fabric
  accounts list            List accounts
  accounts add-offline <name>
  accounts remove <id>
  accounts use <id>
  ms-login --app-id <id>   Microsoft device-code sign-in
  mods list                List modules and their on/off state
  mods enable <id>         Turn a module on in the active profile
  mods disable <id>        Turn a module off in the active profile
  mods sync <jar>          Copy a Drag Client jar into instances/1.8.9/mods
  mods external list       List optional 1.8.9 performance mods
  mods external install <id>   Download and install one optional mod
  mods external remove <id>    Remove one optional mod
  mods external safe-mode on|off   Launch with no optional mods

Global:
  --data-dir <path>        Override %APPDATA%\\.dragclient
  --help                   Show this text`);
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--') {
      positional.push(...argv.slice(index + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const body = arg.slice(2);
      const equals = body.indexOf('=');
      if (equals >= 0) {
        flags[body.slice(0, equals)] = body.slice(equals + 1);
      } else if (argv[index + 1] != null && !argv[index + 1].startsWith('--')) {
        flags[body] = argv[index + 1];
        index += 1;
      } else {
        flags[body] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function progressPrinter() {
  let lastLine = '';
  let stage = '';
  let lastPercent = -1;
  return (event) => {
    const line = `[${event.stage}] ${event.percent}% ${event.text}`;
    if (line === lastLine) return;
    const newStage = event.stage !== stage;
    if (!newStage && event.percent < 100 && event.percent - lastPercent < 5) return;
    lastLine = line;
    lastPercent = event.percent;
    if (newStage) {
      stage = event.stage;
      if (process.stderr.isTTY) process.stderr.write('\n');
    }
    if (process.stderr.isTTY) process.stderr.write(`${line.padEnd(70)}\r`);
    else process.stderr.write(`${line}\n`);
  };
}

function statusPrinter() {
  return (event) => {
    if (process.stderr.isTTY) process.stderr.write(`${''.padEnd(70)}\r`);
    console.error(`[${event.state}] ${event.text}`);
  };
}

function printAccount(account) {
  console.log(`${account.active ? '*' : ' '} ${account.name}  (${account.type === 'microsoft' ? 'Microsoft' : 'offline'})  ${account.id}`);
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || positional.length === 0) {
    usage();
    return 0;
  }

  if (flags['data-dir']) {
    core.init({ dataDir: path.resolve(String(flags['data-dir'])), crypto: devPlaintextCrypto });
  } else {
    core.init({ crypto: devPlaintextCrypto });
  }
  console.warn('[dev] CLI token storage is plaintext (devPlaintextCrypto), not OS-encrypted. The Electron app injects safeStorage.');

  const command = positional[0];

  if (command === 'install') {
    await core.install({
      javaPath: flags.java ? String(flags.java) : undefined,
      onProgress: progressPrinter(),
    });
    console.error('Install complete.');
    return 0;
  }

  if (command === 'play') {
    let accountId = flags.account ? String(flags.account) : undefined;
    if (flags.offline) {
      const account = core.accounts.addOffline(String(flags.offline));
      accountId = account.id;
      console.error(`Using offline account ${account.name} (${account.uuid}).`);
    }

    const result = await core.play({
      accountId,
      memoryMb: flags.memory ? Number(flags.memory) : undefined,
      javaPath: flags.java ? String(flags.java) : undefined,
      modJarPath: flags.mod ? path.resolve(String(flags.mod)) : undefined,
      appId: flags['app-id'] ? String(flags['app-id']) : undefined,
      dryRun: Boolean(flags['dry-run']),
      onProgress: progressPrinter(),
      onStatus: statusPrinter(),
      onLog: (line) => console.log(line),
    });

    if (result.pid == null) {
      console.log('\nDry run command (session token masked):');
      console.log(result.command.join(' '));
      return 0;
    }

    console.error(`Minecraft started (pid ${result.pid}). Log: ${core._paths().gameLog}`);
    if (!result.process) return 0;
    const code = await new Promise((resolve) => result.process.once('exit', (value) => resolve(value)));
    console.error(`Minecraft exited with code ${code}.`);
    return code || 0;
  }

  if (command === 'accounts') {
    const sub = positional[1] || 'list';
    if (sub === 'list') {
      const accounts = core.accounts.list();
      if (!accounts.length) console.log('No accounts yet. Add one with "accounts add-offline <name>".');
      for (const account of accounts) printAccount(account);
      return 0;
    }
    if (sub === 'add-offline') {
      const name = positional[2] || flags.name;
      if (!name) throw new core.CoreError('UNKNOWN', 'Usage: accounts add-offline <name>');
      printAccount(core.accounts.addOffline(String(name)));
      return 0;
    }
    if (sub === 'remove') {
      const id = positional[2] || flags.id;
      if (!id) throw new core.CoreError('UNKNOWN', 'Usage: accounts remove <id>');
      console.log(core.accounts.remove(String(id)) ? 'Account removed.' : 'No such account.');
      return 0;
    }
    if (sub === 'use') {
      const id = positional[2] || flags.id;
      if (!id) throw new core.CoreError('UNKNOWN', 'Usage: accounts use <id>');
      printAccount(core.accounts.setActive(String(id)));
      return 0;
    }
    throw new core.CoreError('UNKNOWN', `Unknown accounts command "${sub}".`);
  }

  if (command === 'ms-login') {
    const appId = flags['app-id'] ? String(flags['app-id']) : '';
    if (!appId) throw new core.CoreError('UNKNOWN', 'Usage: ms-login --app-id <azure-application-id>');
    const flow = await core.auth.microsoftStart({ appId });
    console.log(`Open ${flow.verificationUri} and enter code: ${flow.userCode}`);
    console.log(`The code expires in ${Math.round(flow.expiresIn / 60)} minutes.`);
    const account = await flow.done;
    console.log('Signed in:');
    printAccount(account);
    return 0;
  }

  if (command === 'mods') {
    const sub = positional[1];
    const arg = positional[2];
    if (sub === 'list') {
      for (const mod of core.mods.list()) {
        console.log(`${mod.enabled ? '[x]' : '[ ]'} ${mod.id.padEnd(22)} ${mod.category.padEnd(8)} ${mod.name}`);
      }
      return 0;
    }
    if (sub === 'enable' || sub === 'disable') {
      if (!arg) throw new core.CoreError('UNKNOWN', `Usage: mods ${sub} <module-id>`);
      const mods = core.mods.toggle(String(arg), sub === 'enable');
      const mod = mods.find((entry) => entry.id === String(arg));
      console.log(`${mod.enabled ? 'On' : 'Off'}: ${mod.name} (${mod.id})`);
      return 0;
    }
    if (sub === 'sync') {
      const jar = arg || flags.jar;
      if (!jar) throw new core.CoreError('UNKNOWN', 'Usage: mods sync <path-to-jar>');
      const result = await core.mods.sync(path.resolve(String(jar)));
      console.log(`${result.changed ? 'Copied' : 'Already up to date'}: ${result.path}`);
      return 0;
    }
    if (sub === 'external') {
      const action = positional[2] || 'list';
      const target = positional[3];
      if (action === 'list') {
        const mods = core.mods.external.list();
        for (const mod of mods) {
          const state = mod.installed ? 'installed' : (mod.cached ? 'cached' : '-');
          console.log(`${mod.installed ? '[x]' : '[ ]'} ${mod.id.padEnd(20)} ${mod.version.padEnd(12)} ${state.padEnd(10)} ${mod.license.padEnd(14)} ${mod.name}`);
        }
        if (core.mods.external.safeMode.get()) {
          console.log('Safe mode is on: optional mods are moved aside when the game starts.');
        }
        return 0;
      }
      if (action === 'install' || action === 'enable') {
        if (!target) throw new core.CoreError('UNKNOWN', `Usage: mods external ${action} <id>`);
        const result = await core.mods.external.install(String(target));
        console.log(`${result.changed ? 'Installed' : 'Already installed'}: ${result.id}${result.fromCache ? ' (from cache)' : ''}`);
        const mod = core.mods.external.list().find((entry) => entry.id === String(target));
        console.log(`${mod.name} ${mod.version} — ${mod.license} — ${mod.source}`);
        console.log('Restart Minecraft to load it. Use "mods external safe-mode on" if it breaks the game.');
        return 0;
      }
      if (action === 'remove' || action === 'disable') {
        if (!target) throw new core.CoreError('UNKNOWN', `Usage: mods external ${action} <id>`);
        const result = core.mods.external.remove(String(target));
        console.log(`${result.changed ? 'Removed' : 'Not installed'}: ${result.id}`);
        return 0;
      }
      if (action === 'safe-mode') {
        if (target === 'on' || target === 'off') {
          const on = target === 'on';
          core.mods.external.safeMode.set(on);
          console.log(`Safe mode ${on ? 'on' : 'off'}.`);
          return 0;
        }
        console.log(`Safe mode is ${core.mods.external.safeMode.get() ? 'on' : 'off'}. Usage: mods external safe-mode on|off`);
        return 0;
      }
      throw new core.CoreError('UNKNOWN', `Unknown external mods command "${action}". Use list, install, remove or safe-mode.`);
    }
    throw new core.CoreError('UNKNOWN', `Unknown mods command "${sub || ''}". Use list, enable, disable, sync or external.`);
  }

  usage();
  throw new core.CoreError('UNKNOWN', `Unknown command "${command}".`);
}

main().then((code) => {
  process.exitCode = code || 0;
}).catch((error) => {
  const code = error && error.code ? error.code : 'UNKNOWN';
  const message = error && error.message ? error.message : String(error);
  console.error(`[${code}] ${message}`);
  process.exitCode = 1;
});
