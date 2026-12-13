# Drag Client launcher core

Plain Node.js (CommonJS, Node 18+) library that installs and launches
**Minecraft 1.8.9 with Legacy Fabric**, manages offline accounts, and signs in
with Microsoft. **No Electron imports** — the Electron main process injects
encryption and forwards events to the renderer.

```
launcher-app/core/
  index.js        public API (require this)
  cli.js          command-line test harness (no UI)
  lib/            install, Java, Fabric, launch, accounts, auth, mods, HTTP, ZIP
  test/           node --test unit tests (mocked HTTP)
```

## API

```js
const core = require('./launcher-app/core');

core.init({
  dataDir: '%APPDATA%\\.dragclient',     // optional; this is the default
  crypto: {                               // required before Microsoft sign-in
    encrypt: (str) => string,             // e.g. safeStorage.encryptString(...).toString('base64')
    decrypt: (str) => string,
  },
  log: (line) => {},                      // optional; never receives tokens
});

await core.install({ version: '1.8.9', javaPath?, onProgress });
await core.play({ accountId, memoryMb, javaPath?, modJarPath?, onProgress, onStatus, onLog });
// -> { pid, process?, command? }  (process/command are extras for the CLI)

core.accounts.list();          // [{ id, type: 'offline'|'microsoft', name, uuid, active }]
core.accounts.addOffline(name);
core.accounts.remove(id);
core.accounts.setActive(id);

const flow = await core.auth.microsoftStart({ appId });
// { userCode, verificationUri, expiresIn, done: Promise<Account>, cancel() }
await flow.done;               // public Account shape; never tokens

await core.mods.sync(jarPath); // -> { path, changed, sha256 }

core.mods.external.list();     // optional 1.8.9 performance mods + installed/cached state
await core.mods.external.install(id);   // download (once), verify SHA-1, copy into mods/
core.mods.external.remove(id);          // remove only that catalogue jar
await core.mods.external.setEnabled(id, true);
core.mods.external.safeMode.set(true);  // launch with no optional mods, restored on exit
```

`core.play` installs anything missing first (valid files are skipped), syncs the
mod jar when `modJarPath` is given, and spawns the game **detached**. The
session token is read from the account store internally; it is never returned
or logged.

### Progress events

`{ stage: 'manifest'|'client'|'libraries'|'assets'|'java'|'fabric'|'mod'|'launch', percent: 0-100, text }`

### Status events

`{ state: 'idle'|'installing'|'launching'|'playing'|'error', text }`

### Errors

All failures throw `CoreError { code, message }` where `message` is user-ready:

`NOT_APPROVED`, `NO_OWNERSHIP`, `AUTH_DECLINED`, `AUTH_EXPIRED`, `NETWORK`,
`HASH_MISMATCH`, `JAVA_MISSING`, `UNKNOWN`.

Notable messages:

- `NOT_APPROVED`: “This Microsoft app isn't approved for Minecraft yet. Request
  approval at aka.ms/mce-reviewappid, or use an offline account.”
- `NO_OWNERSHIP`: the Microsoft account does not own Java Edition.
- `AUTH_EXPIRED`: the saved Microsoft session could not be refreshed.
- `JAVA_MISSING`: Java 8 is required; set a Java path or retry the download.

## Paths

Everything is under `dataDir` (`%APPDATA%\.dragclient` by default):

```
accounts.json          offline + Microsoft accounts (tokens encrypted)
runtime\jre-legacy\    Mojang Java 8 runtime
versions\1.8.9\        version JSON, client jar, natives
versions\loader-1.8.9\ cached Legacy Fabric profile
libraries\ assets\
instances\1.8.9\       game directory, mods\, dragclient\, logs\launcher.log
```

## Accounts and tokens

- Offline UUID = standard v3 UUID of `OfflinePlayer:<name>` (MD5), dashed.
- Microsoft: OAuth device code -> Xbox Live -> XSTS -> Minecraft services ->
  ownership check -> profile. Refresh tokens are refreshed automatically when
  the session is within 5 minutes of expiry.
- Tokens are encrypted with the injected `crypto` adapter before they touch
  `accounts.json`, are never logged, and are never returned to callers. A
  failed decrypt or refresh is `AUTH_EXPIRED`. The launch command **and the
  game's own log lines** (1.8.9 prints the session token) are scrubbed before
  they reach `launcher.log` or `onLog`.
- The CLI uses a **dev-only plaintext adapter** (`devPlaintextCrypto`) and warns
  on every run. Never ship that adapter in the Electron app.

## Legacy Fabric

Uses the official meta endpoint:

```
https://meta.legacyfabric.net/v2/versions/loader/1.8.9/<loader>/profile/json
```

Pinned to loader **0.18.3** (0.16+ is required by the README), cached locally so
the game still starts offline. The merged profile uses the loader main class
and loader libraries first (so patched ASM/LWJGL win over vanilla), then vanilla
libraries and the client jar. Patched LWJGL natives are unpacked over the
vanilla natives, honouring `extract.exclude`.

## CLI

```bash
node launcher-app/core/cli.js play --offline Steve
node launcher-app/core/cli.js play --offline Steve --dry-run
node launcher-app/core/cli.js install
node launcher-app/core/cli.js accounts list
node launcher-app/core/cli.js accounts add-offline Alex
node launcher-app/core/cli.js ms-login --app-id <azure-application-id>
node launcher-app/core/cli.js mods sync build/libs/dragclient-1.8.9.jar
node launcher-app/core/cli.js mods external list
node launcher-app/core/cli.js mods external install ksyxis
node launcher-app/core/cli.js mods external safe-mode on
```

Useful flags: `--data-dir <path>` (test in a scratch folder), `--memory <mb>`,
`--java <path>`, `--mod <jar>`, `--dry-run` (prints the launch command with the
session token masked). The game log is written to
`instances\1.8.9\logs\launcher.log`; the CLI streams it until the game exits.

## Tests

```bash
cd launcher-app/core
node --test test/*.test.js
```

Tests cover the full mocked Microsoft/Xbox/Minecraft chain (success, pending,
declined, cancel, not approved, no ownership, refresh), the offline UUID,
encrypted token storage, and the legacy/modern launch argument builder.

## Network hosts

Only these are contacted:

- `piston-meta.mojang.com`, `launchermeta.mojang.com`, `launcher.mojang.com`,
  `piston-data.mojang.com` — version/runtime metadata and files
- `libraries.minecraft.net` — vanilla libraries
- `resources.download.minecraft.net` — assets
- `meta.legacyfabric.net` — loader profile
- `maven.fabricmc.net`, `maven.legacyfabric.net` — loader libraries/natives
- `login.microsoftonline.com` — OAuth device code + refresh
- `user.auth.xboxlive.com`, `xsts.auth.xboxlive.com` — Xbox Live / XSTS
- `api.minecraftservices.com` — Minecraft login and profile/ownership

No telemetry, no auto-update, no other hosts.

## License

GPL-3.0, same as Drag Client. See `THIRD_PARTY.md`.
