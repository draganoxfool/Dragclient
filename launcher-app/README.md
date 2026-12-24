# Drag Client launcher

Tauri 2 launcher for Drag Client (Minecraft 1.8.9, Windows). The UI is plain
HTML, CSS and JavaScript with no bundler. The backend is Rust.

## Requirements

- Windows 10 or 11 with WebView2 (already present on almost all machines)
- Rust stable (`rustup`) and the Tauri 2 CLI (`npm install` installs it)
- Node 18 or newer (only for the module catalogue tool and the Tauri CLI)

## Run

```bash
cd launcher-app
npm install
npm run dev    # tauri dev: opens the launcher with devtools
npm run build  # copies the mod jar and builds the NSIS installer
npm test       # cargo test for launcher-core
node --test tools/cosmetics.test.js   # cosmetic preview asset/format tests
```

Cosmetic preview assets are generated from the Java definitions in `core/` and
committed under `renderer/cosmetics/`. Rebuild or verify them from the repo root
with `./gradlew :core:exportCosmetics` and
`./gradlew :core:exportCosmetics --args=--check`.

## Layout

```
src-tauri/           Tauri app: window, tray, single instance, commands (src/lib.rs), config
launcher-core/       Rust port of the old Node core: install, launch, accounts, Microsoft sign-in,
                     mods, optional mods, cosmetics, updates helpers, with cargo tests
data/                modules.json (generated) and external-mods.json (optional mod catalogue)
tools/               generate-modules.js: rebuilds data/modules.json from the Java sources
                     cosmetics.test.js: Node tests for the generated preview assets/format
renderer/index.html  markup (strict CSP in a meta tag)
renderer/styles.css  the visual system, fonts included with @font-face
renderer/app.js      UI logic and event wiring
renderer/api.js      maps window.drag and window.dragBridge to Tauri commands and events
renderer/mock-api.js fake window.drag data for browser-only previews
renderer/cosmetic-format.js  pure DCM1/DCA1 decoder + generated neutral skin
renderer/figure3d.js WebGL player/cosmetic preview (ports PlayerFigure geometry)
renderer/cosmetics/  generated catalog, meshes, animations, cape strips/faces
renderer/assets/     Unbounded + Hanken Grotesk (SIL OFL) and their licenses
scripts/prepare-mod.js  copies the built 1.8.9 jar to build/dragclient.jar
scripts/sync-version.js bumps every version file from the git tag
build/               dragclient.jar and icon.ico used as bundle resources
```

## Data folder

Everything lives in `%APPDATA%\.dragclient` (same as the old launcher):

```
launcher.json          launcher settings
accounts.json          account list (Microsoft tokens encrypted with the Windows key store)
skin-cache\            your skin for the launcher preview, only when previews use it
instances\1.8.9\
  mods\                Drag Client jar and optional mods
  dragclient\          client.json, profiles\*.json, cosmetics.json
```

Microsoft tokens saved by the Electron launcher used a different encryption
format. They cannot be read by the Rust launcher, so Microsoft accounts sign in
once again after the switch. Offline accounts, profiles and settings carry over.

## Notes

- The release workflow sets `MS_APP_ID` at build time; it is compiled into the
  binary as the bundled Microsoft sign-in app ID.
- The auto-updater checks GitHub Releases and runs the downloaded setup. A
  portable build does not update itself.
- Build with MSVC on Windows for release installers. The GNU toolchain works for
  local checks and debug builds.
