# Drag Client

A Minecraft 1.8.9 launcher and client, built on Legacy Fabric. Drag Client is
free software under the GPL-3.0. It talks only to Mojang/Minecraft, Microsoft
and Fabric services. Cosmetics, profiles and settings stay on your computer.

The launcher is a frameless Electron app. The in-game client adds a module menu,
a draggable HUD and local cosmetics, themed to match the launcher.

## Run it

Windows 10/11, 64-bit:

- `dist/Drag-Client-Setup-0.1.7.exe` installs the launcher, or
- `dist/Drag-Client-0.1.7-portable.exe` runs without installing.

The first Play downloads Minecraft 1.8.9, Java 8 and Legacy Fabric, then starts
the game with the Drag Client mod in `mods/`. Data lives in
`%APPDATA%\.dragclient`; settings and profiles live in
`instances\1.8.9\dragclient`.

## Sign in

- **Offline**: type any name (3-16 characters). Single player and servers that
  run in offline mode accept it.
- **Microsoft**: open Settings, enter your Azure application (client) ID, then
  use Add account. The launcher shows a code and a link; sign in there. The
  device-code flow needs a public client app that allows public client flows.
  Drag Client does not ship a client ID, because that app belongs to you.

Sessions are encrypted with the Windows credential store (`safeStorage`). No
token is written to a log.

## Build from source

Needs JDK 21 for compiling the mod (Java 8 target) and Node 18+ for the
launcher.

```bash
./gradlew :platform:v1_8_9:build
cd launcher-app
npm install
npm start                 # run the launcher from source
npm run selftest          # UI screenshots in launcher-app/selftest
npm run dist              # Windows installer + portable in dist/
```

The mod jar is `platform/v1_8_9/build/libs/dragclient-1.8.9-0.1.7-beta.jar`.
`npm run dist` copies it to `resources/dragclient.jar` inside the app.

The core can run alone, without Electron:

```bash
node launcher-app/core/cli.js accounts add-offline Steve
node launcher-app/core/cli.js play --offline Steve --dry-run
node launcher-app/core/cli.js mods list
node launcher-app/core/cli.js mods disable fps
```

Module data comes from the Java sources. Regenerate it after changing a module:

```bash
node launcher-app/core/tools/generate-modules.js
node launcher-app/core/tools/generate-modules.js --check
```

Tests: `node --test "launcher-app/core/test/*.test.js"`.

## Layout

```
core/            client code, shared by every Minecraft platform
platform/v1_8_9/ 1.8.9 entry point and mixins
launcher-app/    Electron launcher (main, preload, renderer, core client)
dist/            built installers (not in git)
```

## Themes

The game and the launcher share seven presets: White, Silver, Crimson, Ember,
Lime, Ice and Violet. White is the default. Backgrounds are true black glass;
the accent colour can be changed in the client settings.

## Licence and credits

GPL-3.0. See `LICENSE`, `NOTICE` and `TRADEMARKS.md`. Drag Client is a fork of
Cool Client by XonistReal and contributors; the original work is credited in
`NOTICE`. The name, logo and artwork here are original and not connected to the
upstream project's server or store.
