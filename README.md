# Drag Client

<p align="center">
  <b>A free Minecraft 1.8.9 client and launcher.</b><br>
  True black glass · Seven themes · Draggable HUD with 97 modules<br>
  Local cosmetics · Optional Discord Rich Presence<br>
  <sub>GPL-3.0 · No telemetry · No Drag Client server</sub><br>
  <sub>Drag Client is not affiliated with Mojang or Microsoft.</sub>
</p>

![Drag Client launcher](docs/screenshots/launcher.png)

---

## Download

Get the newest installer from the [releases page](https://github.com/draganoxfool/Dragclient/releases/latest).

- `Drag.Client_<version>_x64-setup.exe` installs the launcher (Tauri build, about 5 MB).
- The 2.26.x launcher replaces the Electron launcher. To move from 1.x, install 2.26.2 by hand once. Microsoft accounts sign in again once; offline accounts, profiles and settings stay.
- Releases up to 1.26.11 also had `Drag-Client-<version>-portable.exe` and a `Drag-Client-Setup-<version>.exe` file. Version 2.26 has no portable exe yet.

Drag Client is free software under GPL-3.0. The matching source for each release is this repository at the same tag; see [LICENSE](LICENSE) and [NOTICE](NOTICE).

Windows 10/11, 64-bit. The first Play downloads Minecraft 1.8.9, Java 8 and Legacy Fabric, then starts the game with the Drag Client mod.

## First run

A new install asks for an account before it lets you play:

- **Offline name**: 3 to 16 letters. Works in single player and offline servers.
- **Microsoft**: sign in with the device code. Releases use a bundled public-client app ID when available; if it is missing or sign-in fails, paste your own Azure app ID under Settings and try again.

Sessions are encrypted with the Windows credential store. Tokens never go to a log or a server.

## What's included

### Modules

- **97 modules** across HUD, PvP, Visual, Utility and Social. Every module is a real toggle in the launcher Mods tab and in the in-game menu.

### HUD editor

Drag, resize and style every element to match your screen.

### Themes

White, Silver, Crimson, Ember, Lime, Ice and Violet. True black glass, white accent by default.

### Cosmetics

44 built-in cosmetics: capes, wings, head items (hats, halos, bandanas) and auras. The launcher catalog has All/Capes/Wings/Head/Auras tabs, rarity and season chips, real generated thumbnails and a 3D preview you can drag to turn. The preview uses your own skin when available (turn off **Show my skin in previews** in Settings for the neutral generated skin), and every preview file is generated from the Java cosmetic definitions in `core/`. Only you see them, and the loadout stays in a local file.

### Profiles

Each profile keeps its own module list and settings. A damaged profile is copied to `*.corrupt-<time>` before a new one starts.

### Discord Rich Presence

Optional, off by default, local IPC only. It can show the version, state, server and elapsed time. See [docs/discord-rich-presence.md](docs/discord-rich-presence.md).

### Spotify

Optional HUD card with album art, track info, progress bar and keybinds. Uses Spotify Authorization Code + PKCE with your own Client ID and no client secret. See [docs/spotify.md](docs/spotify.md).

### Automatic updates

Off by default. When on, the installed launcher reads the newest GitHub release every six hours. When a newer version exists, it downloads the setup exe, checks it against `SHA256SUMS.txt`, then asks to restart and runs the installer. Portable builds do not update themselves; download a new setup instead. Setting `PORTABLE_EXECUTABLE_DIR` turns automatic updates off.

### Optional 1.8.9 mods

Ksyxis, Phosphor-Legacy, OptiFabric and OptiFine. They are off by default and download only when you turn them on from the launcher's **Mods → Optional** tab. Installing OptiFine also installs the required OptiFabric.

### Maintenance

Copy the bundled Drag Client jar again, reinstall the launcher, or uninstall it and remove the mod files.

![Mods tab](docs/screenshots/launcher-mods.png)

![Cosmetics tab](docs/screenshots/launcher-cosmetics.png)

![Settings](docs/screenshots/launcher-settings.png)

## Screenshots

| Launcher | In-game HUD |
| --- | --- |
| ![Launcher](docs/screenshots/launcher.png) | ![In-game HUD](docs/screenshots/ingame-hud.png) |


## Your files

Everything lives in `%APPDATA%\.dragclient`:

```
launcher.json          launcher settings (theme, memory, auto-update)
accounts.json          encrypted account list
instances\1.8.9\
  mods\                Drag Client jar
  dragclient\
    client.json        active profile
    profiles\*.json    modules and settings per profile
    cosmetics.json     your local loadout
```

Profiles and module toggles are written atomically. A damaged profile is copied to `*.corrupt-<time>` before a new one starts.

## Build from source

Needs JDK 21 (the mod targets Java 8), Rust stable and Node 18+ (for the Tauri CLI and the module data tool). On Windows, use the MSVC Rust toolchain for installers.

```bash
./gradlew :platform:v1_8_9:build
cd launcher-app
npm install
npm run dev          # Tauri launcher from source
npm test             # Rust core tests
npm run build        # NSIS installer in src-tauri/target/release/bundle/nsis
```

The mod jar is `platform/v1_8_9/build/libs/dragclient-1.8.9-<version>.jar`. `npm run build` copies it to `launcher-app/build/dragclient.jar` and bundles it as a resource.

The launcher backend is Rust (`launcher-app/launcher-core`). The old Electron launcher is gone.

Module data is generated from the Java sources:

```bash
node launcher-app/tools/generate-modules.js
node launcher-app/tools/generate-modules.js --check
./gradlew :core:exportCosmetics
./gradlew :core:exportCosmetics --args=--check
node --test launcher-app/tools/cosmetics.test.js
cargo test --manifest-path launcher-app/launcher-core/Cargo.toml
```

Cosmetic preview files under `launcher-app/renderer/cosmetics/` are generated
from the Java definitions; do not edit them by hand. See
[docs/cosmetics.md](docs/cosmetics.md).

## Known issues

These bugs are known and will be fixed later:

- Small layouts are not responsive yet. When the window is small, elements do not scale or wrap, and text can run outside its box.
- Spotify login can fail with `redirect_uri: Not matching configuration` in the browser. This comes from the settings of the Spotify app that owns your Client ID. The login code sends `http://127.0.0.1:24816/callback`. Add this exact URI to the app in the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and save it.

## More docs

- [Discord Rich Presence](docs/discord-rich-presence.md)
- [Spotify](docs/spotify.md)
- [Handoff and current state](docs/dev/handoff.md)
- [Cosmetics data and assets](docs/cosmetics.md)
- [Releasing](docs/RELEASING.md)
- [Manual smoke test](docs/smoke-test.md)
- [Licence](LICENSE), [credits](NOTICE), [trademarks](TRADEMARKS.md)

## Licence and credit

GPL-3.0. Drag Client is a fork of Cool Client by XonistReal and contributors; their work is credited in `NOTICE`. The Drag Client name, logo and artwork are original. Drag Client is not connected to the upstream project's server or store.
