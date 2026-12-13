# Handoff — Drag Client

Branch `main`. All phases of the integration plan are done and pushed.

## What works now

- **Launcher**: frameless Electron app, 1120x700, strict CSP, sandbox,
  `contextIsolation`. The renderer uses the real core through `preload.js`;
  `--selftest` swaps in `renderer/mock-api.js` so screenshots never download or
  launch anything.
- **Accounts**: offline and Microsoft device-code flow. Tokens use
  `safeStorage` when the OS supports it. Microsoft needs an Azure public-client
  ID, entered under Settings; none is shipped.
- **Play**: installs vanilla 1.8.9, Java 8, Legacy Fabric; copies the mod jar
  with SHA-256 compare and stale-jar cleanup; launches with
  `-Ddragclient.dataDir` and `-Dcoolclient.dataDir`. Status and progress stream
  to the UI. On exit the UI returns to idle or shows the error.
- **Modules**: `launcher-app/core/data/modules.json` is generated from
  `Modules.java`: 95 modules for 1.8.9 plus `client`. The Mods tab lists them
  and toggles the active profile atomically. Toggles are refused while the game
  runs. A damaged profile is backed up as `*.corrupt-<time>`.
- **Cosmetics**: local catalogue in `cosmetics.json`; nothing is uploaded.
- **Themes**: seven presets shared by launcher and game (White, Silver, Crimson,
  Ember, Lime, Ice, Violet), true black glass, white accent by default.
- **Package**: `npm run dist` produces
  `dist/Drag-Client-Setup-0.1.7.exe` and
  `dist/Drag-Client-0.1.7-portable.exe`. The mod jar ships as
  `resources/dragclient.jar`.

## Verified on this machine

- Build: `:platform:v1_8_9:build` passes; jar `dragclient-1.8.9-0.1.7-beta.jar`.
- Core tests: `node --test "launcher-app/core/test/*.test.js"` -> 27/27.
- UI selftest: 13 screenshots, exit 0.
- Real IPC smoke (`electron . --smoke`): account, settings and 96 mods load.
- Packaged app smoke: `dist/win-unpacked/Drag Client.exe --smoke` prints the
  same state, so the jar and asar are correct.
- Real launch: Minecraft 1.8.9 started with Fabric 0.18.3, `dragclient
  0.1.7-beta` in the mod list, no exceptions. The Drag Client cosmetics screen
  rendered in game; the log showed `[DragClient/WARN] Skin for the menu not
  loaded: HTTP 204` (offline account, expected).

Not verified: a full world session with HUD elements on screen, and Microsoft
sign-in with a real Azure app ID.

## Still open

1. In-game HUD: start a world and check the default HUD, the editor and the
   keystrokes on a real screen. The theme change was seen on the cosmetics
   screen only.
2. Microsoft login: needs a public-client Azure app id in Settings.
3. Performance modules: the 1.8.9 performance set is only
   Render Distance, Particle Limit and Smart FPS.
4. The launcher has no Java or jar picker; paths come from
   `%APPDATA%\.dragclient\launcher.json`.

## Commands

```bash
JAVA_HOME=/d/Python/Drag/.tools/jdk21 ./gradlew --no-daemon -q :platform:v1_8_9:build
node launcher-app/core/tools/generate-modules.js --check
node --test "launcher-app/core/test/*.test.js"
cd launcher-app && npm run selftest
cd launcher-app && npm run dist
```

## Rules

GPL-3.0, NOTICE, TRADEMARKS and upstream credit stay. No telemetry,
auto-update, token logging or cheat modules. `launcher-app/core` must not import
Electron. Do not commit `.tools/`, `.agents/`, `Design/`, `prompt*.md`, `dist/`
or the root `node_modules`/stray npm files.
