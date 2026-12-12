# Drag Client

A GPL-3.0 Minecraft PvP client for **1.8.9** (Legacy Fabric) and **1.21.4**
(Fabric), with a desktop launcher. It is a fork of
[Cool Client](https://github.com/XonistReal/coolclient) by XonistReal.

- 60+ legit modules and a drag-and-drop HUD.
- 10 themes, 8 animated menu backgrounds and shader skyboxes.
- Local animated cosmetics: capes, wings, halos, hats, bandanas and auras.
- No server, no store, no telemetry and no auto-update.

![Drag Client main menu](docs/screenshots/main-menu.png)

## Safety

- Every line of the mod is plain, readable Java.
- Drag Client has no server of its own. It never uploads settings, cosmetics or
  tokens, and other players do not receive your cosmetics.
- Microsoft sign-in happens on Microsoft's own pages; your password never
  reaches Drag Client.
- The launcher runs with `contextIsolation`, no Node in the renderer, a strict
  CSP and navigation blocked.

See [SECURITY.md](SECURITY.md), [PRIVACY.md](PRIVACY.md) and
[NOTICE](NOTICE).

## Install the mod

Requires Java 8 or newer for 1.8.9, and Java 21 for 1.21.4.

1. Install [Legacy Fabric](https://legacyfabric.net/) for 1.8.9, or
   [Fabric Loader](https://fabricmc.net/use/) 0.16+ for 1.21.4.
2. Put the matching jar from `platform/v1_8_9/build/libs/` or
   `platform/v1_21_4/build/libs/` in that profile's `mods` folder.
3. Launch the profile. Fabric API is not required.

There are no public Drag Client releases yet; build the jar from source until
one exists.

## Launcher

`launcher-app/` is the new Electron launcher. The UI is done against a mock API;
the core that installs and launches Minecraft is in progress.

```bash
cd launcher-app
npm install
npm run start    # launch
npm run selftest # write screenshots to launcher-app/selftest/
```

The launcher keeps its data in `%APPDATA%\.dragclient`, and the game directory is
`%APPDATA%\.dragclient\instances\1.8.9`. See
[launcher-app/README.md](launcher-app/README.md).

Microsoft sign-in uses your own Azure app ID:

1. In the [Azure portal](https://portal.azure.com), open *App registrations* and
   create a *Personal Microsoft accounts only* app.
2. Under *Authentication*, allow public client flows.
3. Ask Mojang to approve the app for the Minecraft API:
   <https://aka.ms/mce-reviewappid>.
4. Put the *Application (client) ID* in the launcher's Settings.

## Controls

| Key | Action |
|---|---|
| **Right Shift** | open the client menu (HUD editor, mods, cosmetics, settings) |
| **C** | zoom (scroll to adjust) |
| **Left Alt** | freelook (off on servers that block it) |
| Sprint key | toggles sprint when Toggle Sprint is on |

In the HUD editor, drag to move, scroll to resize and right-click for settings.
Hold Shift while dragging to turn off snapping.

## Themes and visuals

- **Themes:** 10 presets with their own animated background, from the menu's
  *Themes* button or the palette on the main menu.
- **Menu backgrounds:** 8 shader backgrounds in the theme colours.
- **Glass:** menus blur what is behind them; text HUD elements can blur too.
- **Skybox:** the Skybox module replaces the overworld sky. Put your own 2:1
  image in `.minecraft/dragclient/skyboxes/` and set *Image File*.
- If menus render wrongly on an old driver, turn off **Shader Rendering** or
  start the game with `-Ddragclient.noshaders=true`.

## Files

`.minecraft/dragclient/` holds:

- `profiles/<name>.json`: module settings.
- `cosmetics.json`: your equipped cosmetics.
- `waypoints.json`: waypoints per server.
- `skyboxes/`: your skybox images.

## Build

JDK 21 is needed for Gradle; the 1.8.9 jar still targets Java 8.

```bash
./gradlew build
```

Jars land in `platform/v1_8_9/build/libs/dragclient-1.8.9-<version>.jar` and
`platform/v1_21_4/build/libs/dragclient-1.21.4-<version>.jar`.

Dev runs: `./gradlew :platform:v1_8_9:runClient` (or `v1_21_4`). Add
`-Pselftest` for the screenshot tour in `run/<version>/screenshots/`.

## Layout

- `core/`: version-independent Java 8 code.
- `platform/`: per-version renderer and mixins.
- `launcher-app/`: Electron launcher (UI plus `core/` Node library).
- `docs/`: screenshots.

## License

GPL-3.0. Drag Client is a fork of Cool Client; see [LICENSE](LICENSE),
[NOTICE](NOTICE) and [TRADEMARKS.md](TRADEMARKS.md). Third-party components are
listed in [THIRD_PARTY.md](THIRD_PARTY.md).
