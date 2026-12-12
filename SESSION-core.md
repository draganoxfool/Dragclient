# SESSION-core (OpenCode / core agent)

Branch: `agent/core` in worktree `../drag-core` (D:\Python\drag-core).
Owns only `launcher-app/core/**` and this file.

## Status: checkpoints 1-4 complete

### Checkpoint 1 — vanilla 1.8.9 installs and launches offline: DONE
- Version manifest -> 1.8.9 JSON (cached), client jar, libraries with OS
  `rules`, SHA-1 verification, natives extraction honoring `extract.exclude`.
- Asset index + assets: 16-way parallel downloads, SHA-1 verify, skip valid,
  `.part` resume with HTTP Range, atomic rename.
- Java 8: Mojang official `jre-legacy` runtime from the runtime manifest into
  `runtime\jre-legacy\`; `javaPath` override; `JAVA_MISSING` on failure.
- Launch: legacy `${...}` `minecraftArguments`, `-Xmx/-Xms` from `memoryMb`,
  `-Djava.library.path`, `-Dfile.encoding=UTF-8`, detached spawn, readable
  log4j XML -> `instances\1.8.9\logs\launcher.log`, status events.
- Offline account UUID = v3 UUID of `OfflinePlayer:<name>`.
- Verified twice (`javaPath` to local Java 8, and downloaded `jre-legacy`):
  log shows `Setting user: Steve`, LWJGL/OpenAL/resource manager start.

### Checkpoint 2 — Legacy Fabric: DONE
- Endpoints verified live (not guessed):
  `https://meta.legacyfabric.net/v2/versions/loader/1.8.9/0.18.3/profile/json`
  and `.../1.8.9` (version list). Loader pinned to **0.18.3** (README requires
  0.16+), profile cached under `versions\loader-1.8.9\`.
- Merged launch: loader main class `net.fabricmc.loader.impl.launch.knot.KnotClient`,
  loader libraries first (patched ASM/LWJGL win over vanilla), then vanilla
  libraries + client jar. Patched LWJGL natives extracted over vanilla natives.
- `core.mods.sync(jarPath)`: SHA-256 compare, atomic copy, removes stale
  `dragclient-*.jar` (tested with dummy jars).
- Verified launch log:
  `Loading Minecraft 1.8.9 with Fabric Loader 0.18.3`, `Loading 4 mods`,
  `Setting user: Steve`, `LWJGL Version: 2.9.4+legacyfabric.17`,
  `Sound engine started`, `Created: 512x512 textures-atlas`.
- Did NOT run `./gradlew :platform:v1_8_9:build` (no prebuilt jar, Gradle build
  not attempted to save time); mod-jar launch is the same path once the jar
  exists, and `mods.sync` is unit/manual tested.

### Checkpoint 3 — accounts + Microsoft login: DONE
- `accounts.json` store: `list/addOffline/remove/setActive`, active account,
  encrypted access/refresh tokens via injected `crypto.encrypt/decrypt`
  (`enc: true` in the file), opaque to callers.
- Device-code flow: Microsoft OAuth -> Xbox Live -> XSTS -> Minecraft login ->
  ownership/profile. Refresh-token path; `AUTH_EXPIRED` when refresh fails.
- `NOT_APPROVED` exact contract message on Minecraft 403/401, `NO_OWNERSHIP`
  on 404 profile, `AUTH_DECLINED` on decline/cancel.
- Tokens never logged, never returned to callers (`play` reads them internally
  by `accountId`). The launch command is redacted before logging, and the
  game's own output (which prints `Session ID is token:<token>:<uuid>`) is
  scrubbed before it reaches `launcher.log` or `onLog`.
- CLI uses `devPlaintextCrypto` and warns every run; Electron must inject
  `safeStorage` (convert the Buffer to a base64 string before injecting).
- Unit tests: 19/19 pass with mocked HTTP; covers full auth chain, pending,
  declined, cancel, not approved, no ownership, refresh, offline UUID,
  encrypted store, launch arg builder and log-token redaction.

### Checkpoint 4 — robustness/docs: DONE
- Retries with exponential backoff, resume-safe downloads, clearer
  `NETWORK` / `HASH_MISMATCH` / `JAVA_MISSING` messages.
- `launcher-app/core/README-core.md`, `THIRD_PARTY.md`, `package.json`.
- No external npm dependencies (dependency-free ZIP reader).

## Exact commands

```powershell
cd D:\Python\drag-core

# Unit tests (Node 24 needs the glob; a bare directory is treated as a module)
node --test "launcher-app/core/test/*.test.js"

# Scratch install (default %APPDATA%\.dragclient if --data-dir omitted)
$dir = Join-Path $env:TEMP 'dragcore-test'
node launcher-app/core/cli.js install --data-dir $dir

# Dry run: prints launch command with the session token masked
node launcher-app/core/cli.js play --offline Steve --dry-run --data-dir $dir

# Real launch (opens the 1.8.9 window, streams the log)
node launcher-app/core/cli.js play --offline Steve --data-dir $dir

# Verify Fabric loaded afterwards
Get-Content "$dir\instances\1.8.9\logs\launcher.log" | Select-String 'Fabric Loader|Setting user'

# Accounts / Microsoft
node launcher-app/core/cli.js accounts list --data-dir $dir
node launcher-app/core/cli.js ms-login --app-id <azure-app-id> --data-dir $dir

# Mod sync
node launcher-app/core/cli.js mods sync .\platform\v1_8_9\build\libs\dragclient-1.8.9.jar --data-dir $dir
```

Note: a 32-bit system Java cannot reserve a 2 GB heap; the downloaded Mojang
`jre-legacy` is 64-bit and works with `memoryMb >= 2048`. `memoryMb` defaults
to 3072.

## Hosts used (only these)

```
piston-meta.mojang.com
launchermeta.mojang.com
launcher.mojang.com
piston-data.mojang.com
libraries.minecraft.net
resources.download.minecraft.net
meta.legacyfabric.net
maven.fabricmc.net
maven.legacyfabric.net
login.microsoftonline.com
user.auth.xboxlive.com
xsts.auth.xboxlive.com
api.minecraftservices.com
```

No telemetry, no auto-update, no upstream (Cool Client) hosts, no other hosts.

## Requests for integration (Freebuff 2)

1. In the main process, call:
   `core.init({ dataDir: path.join(app.getPath('appData'), '.dragclient'), crypto: safeStorageAdapter, log })`.
   `safeStorageAdapter.encrypt` must return a **string** (base64-encode the
   Buffer from `safeStorage.encryptString`), and `decrypt` must decode it.
2. Wire `drag.accounts.addMicrosoft()` to
   `core.auth.microsoftStart({ appId: settings.msAppId })`; forward
   `{ userCode, verificationUri }` on the `auth` event, then `{ done: true }`
   or `{ error }`. `cancelMicrosoft()` calls `flow.cancel()`.
3. `drag.play()` -> `core.play({ accountId: activeAccount.id, memoryMb,
   javaPath, modJarPath })`; forward progress/status/log events.
4. `modJarPath` should point at `platform/v1_8_9/build/libs/dragclient-1.8.9.jar`
   (or the packaged jar). Core copies it to `instances\1.8.9\mods\` and removes
   older `dragclient-*.jar`.
5. Do not read `accounts.json` token fields directly and do not expose them
   through IPC. Use `core.accounts.list()` only.
6. `core.play` returns `{ pid, process, command, ... }`; `pid` is the contract
   field, `process` is only there so the CLI can stream/await the game.

## Mod jar launch verified (post-checkpoint)

The in-game HUD was **not** missing from the core — the earlier launch was
vanilla Legacy Fabric with an empty `mods\` folder. Built and synced the mod on
this machine to prove the path:

```powershell
$env:JAVA_HOME='D:\Python\Drag\.tools\jdk21'
$env:Path="$env:JAVA_HOME\bin;$env:Path"
.\gradlew.bat :platform:v1_8_9:build --offline --console=plain --no-daemon
# -> platform\v1_8_9\build\libs\coolclient-1.8.9-0.1.7-beta.jar
```

Then launched through the core with `modJarPath` and the mod's own smoke test:

```js
core.play({
  memoryMb: 2048,
  modJarPath: 'platform/v1_8_9/build/libs/coolclient-1.8.9-0.1.7-beta.jar',
  jvmArgs: ['-Dcoolclient.selftest=true'],
})
```

`core.mods.sync` renames the non-`dragclient-*` jar to
`instances\1.8.9\mods\dragclient-1.8.9.jar`, so the `extract`/`remap` outputs
load regardless of the Gradle archive name. Log confirmed:

```
Loading 5 mods:
  - coolclient 0.1.7-beta
[CoolClient/INFO] Cool Client 0.1.7-beta ready on Minecraft 1.8.9 (96 modules)
[CoolClient/INFO] Self-test complete
```

Screenshots (including `coolclient-selftest-05-ingame-hud.png`, which shows the
FPS/CPS, coordinates, keystrokes and sprint HUD) are saved under
`instances\1.8.9\screenshots\`. The jar on this branch is still the pre-rebrand
Cool Client code, so the HUD is the old Cool Client HUD; the rebrand agent owns
the visual rename.

## Next steps if continuing

- Optional: add an HTTP retry unit test (mocked 500 then 200) and a ZIP
  extraction unit test with a tiny fixture.
- Optional: after the rebrand, point `modJarPath` at the renamed
  `dragclient-1.8.9.jar` (core already accepts that name without renaming).
- No known blockers.
