# Sessions

## 2026-12-21 — Tauri migration (branch `feat/tauri-launcher`, version 2.26.0)

### Phase 1 — Prepare
- Created branch `feat/tauri-launcher`.
- Added `renderer/api.js`; wired it into `renderer/index.html` before
  `mock-api.js`. `mock-api.js` keeps native window/shell controls when the
  bridge sets `native: true`.
- Extended `scripts/sync-version.js` with `src-tauri/Cargo.toml`,
  `launcher-core/Cargo.toml` and `tauri.conf.json`.
- Bumped every version file to `2.26.0`.
- Checked: `node --check` on `api.js`, `mock-api.js`.

### Phase 2 — Tauri shell
- Added `launcher-app/src-tauri`: `Cargo.toml`, `build.rs`, `tauri.conf.json`,
  `capabilities/default.json`, `src/main.rs`, `src/lib.rs`, icons.
- Window config, window commands, drag command, tray, single instance,
  clipboard, opener.
- Checked: `cargo check` and `cargo build` pass (GNU toolchain, debug exe built).
- Not checked: the live window.

### Phase 3 — Rust core
- Installed Rust stable (GNU toolchain) via rustup; installed Tauri CLI as npm
  dev dependency.
- Wrote `launcher-app/launcher-core` (16 modules) as the port of the Node core.
- Moved catalogue data to `launcher-app/data/` and the generator to
  `launcher-app/tools/generate-modules.js`.
- Wrote 14 Rust tests in `launcher-core/tests/core_tests.rs`.
- Checked: `cargo test` → 14 passed, 0 failed.
- Note: fixed compile errors after the first check; `cargo check` clean now.

### Phase 4 — Launcher glue
- `src-tauri/src/lib.rs` now has all commands and events the UI calls, plus
  settings, play flow, Microsoft device-code flow, update check/download/
  install, maintenance, tray, log redaction.
- Fixed `api.js` Phase 4 argument mapping (named arguments for Tauri commands).
- Checked: `cargo check` clean; `cargo build` produced
  `src-tauri/target/debug/drag-client-launcher.exe`.

### Phase 5 — Packaging and CI
- `package.json`: only `@tauri-apps/cli`; scripts `dev`, `build`, `test`,
  `tauri`. Lockfile regenerated.
- Rewrote `.github/workflows/ci.yml` and `release.yml` for Rust + Tauri.
- Updated `.gitignore` (Rust target folders) and `.gitattributes`
  (`launcher-app/data/modules.json` stays LF).

### Phase 7 — Remove Electron
- Deleted `main.js`, `main-core.js`, `ms-default.js`, `preload.js`,
  `selftest.js`, `scripts/test.js`, `scripts/set-ms-app-id.js`, `selftest/`
  screenshots and the Node `core/` folder.
- Rewrote `launcher-app/README.md`; updated `README.md`, `CONTRIBUTING.md`,
  `docs/RELEASING.md`, `docs/smoke-test.md`, `docs/dev/handoff.md`.
- Added `CHANGELOG.md` entry for 2.26.0.

### Checks run
- `cargo test --manifest-path launcher-app/launcher-core/Cargo.toml` → pass.
- `cargo build` in `launcher-app/src-tauri` → pass (debug exe).
- `node launcher-app/tools/generate-modules.js --check` → up to date (98 modules).
- `node launcher-app/scripts/sync-version.js --check` → all versions agree.
- `node --check` on `renderer/api.js`, `renderer/mock-api.js`,
  `tools/generate-modules.js`, `scripts/*.js`.
- Java build not re-run for this change.

### Not checked yet
- Release build with MSVC and `tauri build` (NSIS installer).
- Live window in WebView2, tray, drag, zoom, open folder.
- Real Microsoft sign-in and real Minecraft 1.8.9 launch from Tauri.
- Auto-update against a real GitHub release.

### Next
1. Install MSVC Rust toolchain and run `npm run build` for an installer.
2. Run `npm run dev`, test window/tray/accounts/mods, then launch 1.8.9.
3. Commit on `feat/tauri-launcher`, open a PR, then tag `v2.26.0`.

### Final check pass (same session)
- `cargo test` in `launcher-app/launcher-core`: 14 passed, 0 failed.
- `cargo build` in `launcher-app/src-tauri`: Finished (debug exe rebuilt).
- `node launcher-app/scripts/sync-version.js --check`: versions agree at 2.26.0.
- `node launcher-app/tools/generate-modules.js --check`: up to date (98 modules).
- `node --check` on edited JS files: pass.
- Still not run: MSVC release build, `tauri build`, live window, real launch.
