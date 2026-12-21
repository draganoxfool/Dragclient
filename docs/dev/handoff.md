# Handoff — Drag Client

Branch `main`. All phases of the integration plan are done and pushed.

## What works now

- **Launcher**: frameless Tauri 2 window (Windows), 1120x700, strict CSP meta
  tag. The renderer uses `renderer/api.js` to call Rust commands in
  `src-tauri/src/lib.rs`; `renderer/mock-api.js` is only for browser previews.
  Electron files are removed.
- **Accounts**: offline and Microsoft device-code flow. Tokens are encrypted
  with XChaCha20-Poly1305; the key lives in the Windows Credential Manager
  (`keyring`). Old Electron tokens cannot be read and need one new sign-in.
  Microsoft needs an Azure public-client ID, entered under Settings, or the
  `MS_APP_ID` build secret; none is shipped by default.
- **Play**: installs vanilla 1.8.9, Java 8, Legacy Fabric; copies the mod jar
  with SHA-256 compare and stale-jar cleanup; launches with
  `-Ddragclient.dataDir` and `-Dcoolclient.dataDir`. Status and progress stream
  to the UI. On exit the UI returns to idle or shows the error.
- **Modules**: `launcher-app/data/modules.json` is generated from
  `Modules.java`: 97 modules for 1.8.9 plus `client`. The Mods tab lists them
  and toggles the active profile atomically. Toggles are refused while the game
  runs. A damaged profile is backed up as `*.corrupt-<time>`.
- **Cosmetics**: local catalogue in `cosmetics.json`; nothing is uploaded.
- **Themes**: seven presets shared by launcher and game (White, Silver, Crimson,
  Ember, Lime, Ice, Violet), true black glass, white accent by default.
- **Package**: `cd launcher-app && npm run build` runs `tauri build` and
  produces an NSIS installer under
  `launcher-app/src-tauri/target/release/bundle/nsis/`. The mod jar ships as a
  bundle resource. The release workflow reads the version from the git tag.
  There is no portable exe yet. The updater checks GitHub Releases, downloads
  the setup exe, checks SHA256SUMS.txt and runs it.

## Verified on this machine

- Build: `:platform:v1_8_9:build` passes; jar `dragclient-1.8.9-<version>.jar`.
- Core tests and Java tests run in CI.
- `cargo test --manifest-path launcher-app/launcher-core/Cargo.toml`: 14 tests
  pass (accounts, cosmetics, mods, optional mods, launch command, releases,
  zip, rules, auth constants).
- `cargo build` in `launcher-app/src-tauri` passes with the GNU Rust toolchain
  (debug exe). Release installers need the MSVC toolchain and `tauri build`.
- Earlier Electron checks (selftest screenshots, real 1.8.9 launch) belong to
  the Electron launcher and were not repeated on Tauri yet.

Not verified yet on Tauri: the window in a live session, tray hide/show, real
IPC from the UI, Microsoft sign-in, the updater, the installer, and a real
1.8.9 launch. See `docs/smoke-test.md`.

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
node launcher-app/tools/generate-modules.js --check
cargo test --manifest-path launcher-app/launcher-core/Cargo.toml
cd launcher-app && npm run dev
cd launcher-app && npm run build
```

## Rules

GPL-3.0, NOTICE, TRADEMARKS and upstream credit stay. No telemetry,
auto-update, token logging or cheat modules. The renderer must not get file or
process access directly; all privileged work stays in Rust commands. Do not commit `.tools/`, `.agents/`, `Design/`, `prompt*.md`, `dist/`
or the root `node_modules`/stray npm files.
