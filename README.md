<h1 align="center">Drag Client</h1>

<p align="center">
  A fast, modern launcher and PvP client for <b>Minecraft 1.8.9</b>, with a
  <b>1.21.4</b> crystal-PvP build.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-blue.svg"></a>
  <a href="https://github.com/draganoxfool/Dragclient/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/draganoxfool/Dragclient?include_prereleases&label=release"></a>
</p>

![Drag Client launcher](docs/screenshots/launcher.png)

Drag Client is a desktop launcher plus an in-game client for classic Minecraft PvP.
The launcher installs everything for you (Minecraft, Legacy Fabric, Mojang's Java 8
runtime, libraries and assets), keeps mods and cosmetics in sync, and starts the game
with one button. In game you get a drag-and-drop HUD, 60+ modules, animated cosmetics,
10 themes and shader skyboxes. The whole interface is drawn on the GPU with
anti-aliased SDF shapes, frosted glass and animated backgrounds.

Drag Client is in beta and open source. There is no obfuscation, no analytics and
no auto-updater.

## Screenshots

| Cosmetics | Mods |
|---|---|
| ![Cosmetics tab](docs/screenshots/launcher-cosmetics.png) | ![Mods tab](docs/screenshots/launcher-mods.png) |

| Settings | Microsoft sign-in |
|---|---|
| ![Settings tab](docs/screenshots/launcher-settings.png) | ![Microsoft device-code sign-in](docs/screenshots/launcher-signin.png) |

| In-game HUD | Shader skyboxes |
|---|---|
| ![In-game HUD](docs/screenshots/ingame-hud.png) | ![Aurora skybox](docs/screenshots/sky-aurora.png) |

## Features

### Launcher

- **One-click install.** Downloads Minecraft 1.8.9, Legacy Fabric, the Java 8
  runtime, libraries and assets, verifying every file by SHA-1 and resuming
  interrupted downloads.
- **Accounts.** Offline names work in singleplayer and on offline-mode servers.
  Microsoft device-code sign-in unlocks online servers; the session is refreshed
  automatically and stored encrypted on your PC.
- **Mods that stay in sync.** Point the launcher at a Drag Client jar once; it
  compares SHA-256, replaces changed builds atomically and removes old copies.
- **You stay in control.** Pick memory, open the game folder, watch live progress
  and stream the game log from the launcher.
- **One design system.** The launcher and the in-game menus share themes, accent
  colour, motion settings and fonts.

### In game

- **60+ modules** across HUD, Combat, Visual, Mechanic, Utility and Performance,
  with per-module settings and profiles.
- **Drag-and-drop HUD editor.** Move, resize and snap elements; give any text
  element a background, blur or shadow.
- **Cosmetics.** Capes, hats and wings that only you can see by default, shared
  with the launcher's Cosmetics tab.
- **10 themes** (Aurora, Midnight, Synthwave, Sakura, Inferno, Ocean, Terminal,
  Royal, OLED and the light Snow theme).
- **8 animated menu backgrounds** and shader skyboxes (Aurora Night, Deep Space,
  Nebula, Sunset, Synthwave, Cotton Candy, Blood Moon, Dynamic, or your own image).
- **Fallback renderer.** If an old driver renders menus incorrectly, turn off
  **Shader Rendering** in Settings (or start with `-Dcoolclient.noshaders=true`).

## Install

### Launcher (recommended)

1. Download the Windows launcher from the
   [latest release](https://github.com/draganoxfool/Dragclient/releases/latest).
   The signed build ships as a zip; until it is published, build it from source
   (see [Building from source](#building-from-source)).
2. Unzip it anywhere and run **Drag Client.exe**. Java is bundled, so nothing else
   needs installing.
3. Pick an account in the top-right corner, choose **1.8.9**, set your memory and
   press **Play**.

The launcher downloads and updates Minecraft, Legacy Fabric and Mojang's Java
runtime, keeps its client jar in sync, and stores everything in
`%APPDATA%\.dragclient`.

### Mod only

Download the jar for your Minecraft version from the
[latest release](https://github.com/draganoxfool/Dragclient/releases/latest).

**1.8.9 (classic PvP)**

1. Install [Legacy Fabric](https://legacyfabric.net/) Loader **0.16 or newer** for 1.8.9.
2. Put the Drag Client 1.8.9 jar in `.minecraft/mods`.
3. Launch the Legacy Fabric 1.8.9 profile.

**1.21.4 (crystal PvP)**

1. Install [Fabric Loader](https://fabricmc.net/use/) **0.16 or newer** for 1.21.4.
2. Put the Drag Client 1.21.4 jar in `.minecraft/mods`.
3. Launch the Fabric 1.21.4 profile.

Fabric API is **not** required on either version. Drag Client works with or
without it.

### Microsoft sign-in

Microsoft sign-in uses **your own Azure application ID**, so Drag Client never
needs a shared secret and your password only ever goes to microsoft.com.

1. In the [Azure portal](https://portal.azure.com) open *App registrations* and
   create **New registration**. Choose *Personal Microsoft accounts only*.
2. Under *Authentication*, enable **Allow public client flows**.
3. Ask Mojang to approve the app for the Minecraft API:
   <https://aka.ms/mce-reviewappid>.
4. Paste the *Application (client) ID* into the launcher's **Settings → Microsoft
   app ID**, then press the account button and choose **Sign in with Microsoft**.

The launcher shows a short code and opens the Microsoft page; approve it there
and the account appears in the launcher. If the app has not been approved, Drag
Client tells you so and offers to use an offline account instead.

## Controls

| Key | Action |
|---|---|
| **Right Shift** | Open Drag Client (HUD editor, mods, cosmetics, themes, settings) |
| **C** | Zoom (scroll while zooming to adjust) |
| **Left Alt** | Freelook (automatically disabled on servers that disallow it) |
| Sprint key | Toggles sprint while **Toggle Sprint** is on |

In the HUD editor, drag elements to move them, scroll to resize and right-click
for per-element settings. Hold **Shift** while dragging to disable snapping.

## Themes and skyboxes

- **Themes:** open the menu (**Right Shift**) and pick **Themes** in the sidebar.
  The launcher shares the theme's accent colour and motion settings.
- **Menu backgrounds:** eight animated shader backgrounds that follow the theme's
  colours.
- **Glass:** menus blur whatever is behind them. Any text HUD element can do the
  same by enabling **Background**, then **Blur Behind**.
- **Skybox:** the **Skybox** module (Visual) replaces the overworld sky. For a
  custom sky, put an equirectangular (2:1) PNG or JPG in the game's internal
  `coolclient/skyboxes/` folder and select **Image File**. **Match Fog** blends
  distant terrain into the new horizon.

## Where things are saved

**Launcher** (`%APPDATA%\.dragclient`):

- `accounts.json` — offline and Microsoft accounts (tokens encrypted).
- `runtime\jre-legacy\` — the Mojang Java 8 runtime.
- `versions\1.8.9\`, `libraries\`, `assets\` — the game installation.
- `instances\1.8.9\` — game folder, `mods\`, logs and screenshots.

**In game** (your Minecraft folder, under the internal `coolclient/` folder kept
for upgrade compatibility):

- `profiles/<name>.json` — module settings and profiles.
- `cosmetics.json` — equipped cosmetics.
- `waypoints.json` — per-server waypoints.
- `skyboxes/` — your own skybox images.

## Is it safe?

- **Releases are built from this source by GitHub**, with SHA-256 checksums and a
  signed provenance record you can verify. See [SECURITY.md](SECURITY.md).
- **Your password never touches Drag Client.** Microsoft sign-in happens on
  microsoft.com. Tokens are encrypted on your PC and are never sent to the Drag
  Client server, returned to the UI or written to logs.
- **No ads, no analytics, no hidden downloads.** The game contacts the Drag Client
  server only if you enable online cosmetics; the welcome screen explains exactly
  what that sends. See [PRIVACY.md](PRIVACY.md).
- **No obfuscation.** The client is plain Java and the launcher is plain
  JavaScript — you can read every line in this repository.

## Building from source

Requires **JDK 21** for Gradle (the 1.8.9 mod still targets Java 8) and **Node 18+**
for the Electron launcher and its core library.

```bash
# Mod jars for both Minecraft versions
./gradlew build
# -> platform/v1_8_9/build/libs/ and platform/v1_21_4/build/libs/

# Legacy Java launcher
./gradlew :launcher:run
./gradlew :launcher:packageWindows
# -> dist/DragClientLauncher-<version>-windows.zip

# Electron launcher
cd launcher-app
npm install
npm run dev        # opens the launcher with DevTools
npm run selftest   # tours every screen and writes selftest/*.png

# Launcher core tests (plain Node, mocked HTTP)
node --test "launcher-app/core/test/*.test.js"
```

Dev runs: `./gradlew :platform:v1_21_4:runClient` (or `:platform:v1_8_9:runClient`).
Add `-Pselftest` to run the automated screenshot tour, which saves to
`run/<version>/screenshots/`. `-PwithFabricApi` (1.21.4 only) adds Fabric API to
verify compatibility, and
`./gradlew :platform:v1_21_4:prodClient -Pselftest` runs the release jar exactly
the way a real install loads it.

### Project layout

- `core/` — version-independent Java 8 client code: modules, HUD, menus,
  cosmetics, config. The GLSL for the UI, backgrounds and skies lives in
  `core/src/main/resources/assets/coolclient/shaders/`.
- `platform/v1_8_9`, `platform/v1_21_4` — thin per-version layers (renderer and
  mixins) implementing a small `Gpu` interface.
- `launcher-app/` — the Electron launcher (`main.js`, `preload.js`, `renderer/`)
  and `launcher-app/core/`, its dependency-free Node library for install,
  launch, accounts and Microsoft auth.
- `launcher/` — the original Java/LWJGL launcher, kept while the Electron
  launcher reaches parity.
- `server/` — the cosmetics/presence/entitlements API, a relay and a Cloudflare
  Workers build. See `server/relay/README.md` and `server/worker/README.md`.

See [PLAN.md](PLAN.md) for the roadmap and [MONETIZATION.md](MONETIZATION.md) for
how cosmetics are funded while the code stays open source.

## License

Drag Client is free software under the [GNU GPL v3](LICENSE). The name and logo
are not covered by the license; see [TRADEMARKS.md](TRADEMARKS.md).

Drag Client is not affiliated with Mojang Studios or Microsoft. Minecraft is a
trademark of Microsoft.
