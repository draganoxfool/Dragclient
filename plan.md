# Plan: move the launcher from Electron to Tauri 2 (Rust)

Branch: `feat/tauri-launcher`. Target version: `2.26.0`. Windows only.

## Goal

Replace the Electron main process, the Electron preload and the Node core with
a Tauri 2 app and a Rust crate. Keep the renderer (HTML/CSS/JS) and the data
folder `%APPDATA%\.dragclient` unchanged.

## Phases

### Phase 1 — Prepare (done)
- Branch `feat/tauri-launcher`.
- `renderer/api.js` maps `window.drag` and `window.dragBridge` to Tauri
  commands and events. Electron preload files were the first backend behind it.
- `renderer/mock-api.js` stays for browser previews; it keeps native Tauri
  window and shell controls.
- Version bumped to `2.26.0` with `scripts/sync-version.js`, which now also
  covers `src-tauri/Cargo.toml`, `launcher-core/Cargo.toml` and
  `tauri.conf.json`.

### Phase 2 — Tauri shell (done, live window not reviewed)
- `launcher-app/src-tauri`: `tauri.conf.json` (1120x700, min 900x560, no
  decorations, transparent, shadow off), `capabilities/default.json`.
- Rust commands: `win_minimize`, `win_maximize`, `win_close`, `win_zoom`,
  `win_start_drag`, `win_hide_to_tray`, `clipboard_write`, `shell_open_folder`,
  `shell_open_logs`.
- Tray icon (Open / Quit, left click), single-instance plugin (focus first
  window), clipboard plugin, opener plugin.
- `api.js` disables `-webkit-app-region` under Tauri and drags from `.top`.

### Phase 3 — Rust core (done, tests pass)
`launcher-app/launcher-core` mirrors the old Node core:
- `errors`, `util`, `paths`, `crypto` (keyring + XChaCha20-Poly1305)
- `accounts` (offline + Microsoft, msa→microsoft migration, corrupt-safe)
- `auth` (device code, Xbox/XSTS/Minecraft chain, refresh)
- `http` (retry, JSON/form helpers, resumable download with SHA-1, pool)
- `versions`, `java`, `fabric`, `zip`, `launch` (command build, log writer,
  log4j XML events, spawn with piped output)
- `mods`, `external_mods` (optional mods, safe mode, OptiFine page resolve),
  `cosmetics`, `releases`
- Catalogue data moved to `launcher-app/data/`; tool moved to
  `launcher-app/tools/generate-modules.js`.
- Tests: `launcher-core/tests/core_tests.rs`, 14 tests.

### Phase 4 — Launcher glue (done, tests pass)
`src-tauri/src/lib.rs` mirrors `main-core.js`: settings, status/progress/auth/
update/maintenance events, play flow, Microsoft sign-in flow, auto-update
check + download + install via GitHub Releases and SHA256SUMS.txt,
reinstall/uninstall, data deletion on exit, default jar lookup, logging with
JWT redaction.

### Phase 5 — Packaging and CI (done, CI not run)
- `npm run dev` / `npm run build` (`tauri dev` / `tauri build`), Tauri CLI as
  dev dependency.
- CI: `cargo test` for `launcher-core`; Windows job builds the jar, runs tests
  and `npm run build`.
- Release: sync versions, Gradle build, Rust tests, `npm run build` with
  `MS_APP_ID`, upload jar + NSIS setup + `SHA256SUMS.txt`, attestation, draft.
- No portable exe yet. Old Electron installs must install 2.26.0 by hand once.

### Phase 6 — Checks (done, with limits)
- Passed: `cargo test` in `launcher-core` (14 tests), `cargo build` for
  `src-tauri` (debug, GNU toolchain), `node --check` on renderer/scripts,
  `generate-modules.js --check`, `sync-version.js --check`.
- Not done: release MSVC build, installer, live window, tray, updater, real
  Microsoft sign-in, real Minecraft launch on Tauri.

### Phase 7 — Remove Electron (done)
- Deleted `main.js`, `main-core.js`, `ms-default.js`, `preload.js`,
  `selftest.js`, `scripts/test.js`, `scripts/set-ms-app-id.js`, the Node core
  tests and the `core/` Node launcher folder.
- `package.json`: only `@tauri-apps/cli`; no Electron packages.
- Docs updated: `README.md`, `launcher-app/README.md`, `CONTRIBUTING.md`,
  `docs/RELEASING.md`, `docs/smoke-test.md`, `docs/dev/handoff.md`.

## Decisions

- Full Rust backend, no Node sidecar.
- Own updater (GitHub API + SHA256SUMS.txt + setup exe) instead of
  `tauri-plugin-updater`, so no signing key is needed yet.
- Token encryption: Windows Credential Manager key + XChaCha20-Poly1305.
  Electron safeStorage tokens cannot be read → one new Microsoft sign-in.
- Frameless transparent window uses `shadow: false`; check look on a real
  screen.
- Renderer CSS still has `-webkit-app-region`; `api.js` overrides it.

## Open risks

- Live UI in WebView2 (fonts, transparency, drag, zoom) was not viewed.
- `tauri build` with MSVC and the NSIS config were not run here.
- Tray icon uses `icon-128.png` copied into `src-tauri/icons/`.
- The updater trusts GitHub Releases + SHA256SUMS.txt; there is no code
  signature check of the installer beyond that.
