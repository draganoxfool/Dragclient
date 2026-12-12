# Handoff — Drag Client integration

Branch: `main`. Last work stopped in the middle of Phase 2 (real module API).

## Done

- Merged `agent/ui` and `agent/core` into `main`.
  - Merge commits: `f1cfa4a` (ui), `14720af` (core).
  - README conflict resolved with the core version; it still needs the final
    rewrite (Phase 6).
- Baseline build passes:
  `JAVA_HOME=D:\Python\Drag\.tools\jdk21 ./gradlew :platform:v1_8_9:build`
  writes `dragclient-1.8.9-0.1.7-beta.jar`.
- Electron dependencies are in place: `launcher-app/node_modules` includes
  Electron 45.7.0 (copied from the worktree, binary present).
- **Phase 1 (data directory) is written but not yet tested:**
  - `ConfigManager`: reads `dragclient.dataDir`, falls back to
    `coolclient.dataDir`, then `<gameDir>/dragclient`.
  - `core/lib/state.js`: `resolveClientData()` prefers
    `<instance>/dragclient`, then `<instance>/coolclient`, else creates
    `<instance>/dragclient`. `migrateLegacyClientData()` renames or copies
    `profiles`, `client.json`, `cosmetics.json`, `cosmetics/`,
    `waypoints.json`, `skyboxes/` once and logs it.
  - `core/lib/launch.js`: passes both `-Ddragclient.dataDir` and
    `-Dcoolclient.dataDir` with the resolved path; no hardcoded path left.
  - `platform/v1_8_9/build.gradle` already uses
    `archivesName = "dragclient-1.8.9"`.

## Current state after the rebrand merge

- Java packages are already `dev.dragclient`; mod id is `dragclient`.
- Server, store, API client, remote catalog and online cosmetics are gone.
- Cosmetics are local only; `Entitlements` is an offline stub.
- The old Java `launcher/` is deleted; `launcher-app/` is the Electron app.
- `launcher-app/core` is merged and its CLI is present.
- There is a stash `stash@{0} pre-merge` with the old
  `docs/screenshots/main-menu.png` / `screenshots/main-menu.png` changes. Drop
  it unless those files are needed.

## Known problems

1. `node launcher-app/core/cli.js play --offline Steve --dry-run ...` hangs:
   `core.play()` installs before it prints the command, and the install needs
   network. Test the dry run after a successful install, or add a real
   pre-install dry-run path.
2. Phase 2 is not started beyond reading the code: `modules.json`,
   `lib/mods.js`, CLI and tests are still missing. The Java module list is
   spread over `Modules.java` plus helper classes; a source parser must follow
   `m.register(new X())` and helper `register(m)` calls, then filter to
   `OLD_ANIMATIONS`, `MOUSE_DELAY_FIX`, `BORDERLESS`, `TEXTURE_ANIMATIONS`,
   `MOTION_BLUR` (drop `CLIENT`) and map categories. Target: 95 modules
   (96 with `client`), ids checked against a real profile.
3. No profile exists on this machine to compare ids
   (`APPDATA%\.dragclient\instances\1.8.9\dragclient\profiles` is absent), so
   the parser must be validated another way, for example by running the game
   once with the new jar.
4. In-game theme, IPC wiring, packaging and docs (Phases 3-6) are untouched.

## Next exact steps

```bash
cd D:/Python/Drag
JAVA_HOME=D:/Python/Drag/.tools/jdk21 ./gradlew :platform:v1_8_9:build
cd launcher-app && npm run selftest
```

Then continue with Phase 2: `tools/generate-modules.js`, `core/data/modules.json`,
`core/lib/mods.js`, CLI commands and unit tests. Continue with Phase 3
(`main.js`/`preload.js` IPC), then Phase 4 (HUD theme), Phase 5 (packaging),
Phase 6 (QA and docs).

## Rules that still apply

- GPL-3.0, `NOTICE`, upstream headers and TRADEMARKS stay.
- No server, telemetry, auto-update, token logging or cheating modules.
- Keep `launcher-app/core` free of Electron imports.
- Commit after each phase.
