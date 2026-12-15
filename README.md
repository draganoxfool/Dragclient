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

Get the newest installer or portable exe from the [releases page](https://github.com/draganoxfool/Dragclient/releases/latest).

- `Drag-Client-Setup-1.26.11.exe` installs the launcher.
- `Drag-Client-1.26.11-portable.exe` runs without installing.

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

![Themes](docs/screenshots/themes.png)

### Cosmetics

Capes, hats, wings and more. The launcher shows a 3D preview you can drag to turn. Only you see them, and the loadout stays in a local file.

![Cosmetics](docs/screenshots/cosmetics.png)

![Cosmetics in game](docs/screenshots/cosmetics-ingame.png)

### Profiles

Each profile keeps its own module list and settings. A damaged profile is copied to `*.corrupt-<time>` before a new one starts.

### Discord Rich Presence

Optional, off by default, local IPC only. It can show the version, state, server and elapsed time. See [docs/discord-rich-presence.md](docs/discord-rich-presence.md).

### Spotify

Optional HUD card with album art, track info, progress bar and keybinds. Uses Spotify Authorization Code + PKCE with your own Client ID and no client secret. See [docs/spotify.md](docs/spotify.md).

### Automatic updates

Off by default. When on, the installed launcher reads the release feed on GitHub every six hours, downloads a newer installer and installs it when the launcher closes. The portable exe does not update itself; download a new setup instead. Each download is checked against the release checksum file.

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

| Main menu | Mod menu |
| --- | --- |
| ![Main menu](docs/screenshots/main-menu.png) | ![Mod menu](docs/screenshots/mod-menu.png) |

| Sky themes | Glass |
| --- | --- |
| ![Sky sunset](docs/screenshots/sky-sunset.png) | ![Glass](docs/screenshots/glass-1.8.9.png) |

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

Needs JDK 21 (the mod targets Java 8) and Node 18+.

```bash
./gradlew :platform:v1_8_9:build
cd launcher-app
npm install
npm start            # launcher from source
npm run selftest     # UI screenshots in launcher-app/selftest
npm run dist         # installer + portable exe in dist/
```

The mod jar is `platform/v1_8_9/build/libs/dragclient-1.8.9-1.0.0.jar`. `npm run dist` copies it into the app as `resources/dragclient.jar`.

The core also runs without Electron:

```bash
node launcher-app/core/cli.js accounts add-offline Steve
node launcher-app/core/cli.js play --offline Steve --dry-run
node launcher-app/core/cli.js mods list
node launcher-app/core/cli.js mods disable fps
```

Module data is generated from the Java sources:

```bash
node launcher-app/core/tools/generate-modules.js
node launcher-app/core/tools/generate-modules.js --check
cd launcher-app && npm test
```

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
