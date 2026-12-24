# Changelog

## Unreleased

- Launcher: real cosmetics preview. The fake SVG catalog and WebGL mannequin are
  replaced by the full 44-item catalog generated from the Java definitions in
  `core/` (20 capes + 24 mesh cosmetics), with All/Capes/Wings/Head/Auras tabs,
  rarity and season chips, generated cape face images, lazy 3D thumbnails and a
  drag-to-turn 3D figure wearing your equipped cosmetics.
- Launcher: preview meshes/animations/capes are exported deterministically by
  `./gradlew :core:exportCosmetics`, stay under 6 MB, and are verified by
  `--check` plus Node tests in CI.
- Launcher: the 3D preview shows your own Microsoft account skin when available,
  with a new **Settings -> Show my skin in previews** toggle (on by default). The
  skin is cached locally by the Rust backend and a neutral 64 x 64 skin generated
  in JavaScript is used when unavailable or off.
- Launcher: the Cosmetics tab now lists the full local catalog and preserves
  existing `colors`, `chroma` and unknown loadout keys when equipping.

## 2.26.2

- Launcher: update check now finds the Tauri installer (`Drag.Client_<version>_x64-setup.exe`), not only the old Electron name. Before this, "Update" and "Reinstall launcher" said the release has no installer.

## 2.26.1

- Launcher: fix the bundled Drag Client jar path. The 2.26.0 installer placed it in `_up_/build/dragclient.jar`, so Play said "The bundled Drag Client jar is missing." The jar and icon now sit next to the launcher exe.

## 2.26.0

- Launcher: switched from Electron to Tauri 2 with a Rust backend
  (`launcher-app/launcher-core`). The UI (HTML/CSS/JS) and the data folder
  `%APPDATA%\.dragclient` stay the same. Windows only for now.
- Launcher: Microsoft tokens now use the Windows Credential Manager key and
  XChaCha20-Poly1305. Tokens saved by the Electron launcher cannot be read, so
  Microsoft accounts sign in once again. Offline accounts, profiles and
  settings carry over.
- Launcher: updater reads GitHub Releases, downloads the setup exe and checks
  it against `SHA256SUMS.txt` before running it. There is no portable exe yet.
- Dev: module catalogue moved to `launcher-app/data/`; generator moved to
  `launcher-app/tools/generate-modules.js`. The version script now also bumps
  the Cargo and Tauri config files.

## 1.26.11

- Launcher: optional 1.8.9 mods are now available in the **Mods → Optional**
  tab, including OptiFabric and OptiFine. They download on demand from their
  official sources with checksum checks, and installing OptiFine also installs
  the required OptiFabric.

## 1.26.10

- Linux: Microsoft sign-in works when Electron does not detect a system
  keyring, using its basic_text token storage fallback instead of failing.

## 1.26.1

- Optional mods: OptiFabric 2.3.6 and OptiFine 1.8.9 HD U M5 are in the
  optional mod list. Both are off by default and checked against pinned
  checksums.
- Spotify module: HUD card with album art, title, artist and progress bar, plus
  keybinds and clickable controls (Shift + click in the HUD editor). Uses
  Authorization Code + PKCE with your own Client ID.
- Microsoft sign-in: releases can embed a bundled app ID from the `MS_APP_ID`
  secret, with a fallback to the user's own app ID in Settings.
- Settings: "Open logs folder" button, issue template log instructions, and
  token redaction in launcher log lines.
- Release: versions now come from the git tag; Windows packaging is checked in
  CI and the experimental 1.21.4 jar is no longer attached to releases.

## 1.0.0

First release.

- 96 modules in HUD, PvP, Visual, Utility and Social, with a draggable HUD.
- Seven themes, true black glass, white accent by default.
- Local cosmetics, profiles, onboarding, tray mode and account refresh.
- Optional Discord Rich Presence. Off by default. Local IPC only, no bot or
  token. Settings are live and the card clears when the game closes.
- Optional automatic updates in the installed launcher. Off by default. It
  checks GitHub Releases every six hours, shows the download progress and
  installs the signed release when the launcher closes. The portable exe and
  development builds check but do not update.
- Maintenance: reinstall the bundled mod jar, reinstall the launcher from the
  latest release (checksum checked), or uninstall the launcher and the mod.
- New launcher screenshots and docs.

Known gaps:

- The build is unsigned, so Windows SmartScreen warns and the automatic update
  runs an unsigned installer that is checked against the release checksum file
  only.
- Users must supply their own Microsoft app ID.
- Discord art assets are not uploaded yet.
