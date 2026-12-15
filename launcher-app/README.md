# Drag Client launcher

Electron launcher for Drag Client (Minecraft 1.8.9). Plain JavaScript, no
bundler. The renderer runs against a mock of the `window.drag` API until the
core integration is wired in.

## Run

```bash
cd launcher-app
npm install
npm run dev      # opens the launcher with devtools
npm run start    # normal launch
npm run selftest # tours the tabs and modals, writes selftest/*.png, exits
```

`selftest` needs a visible desktop session; the screenshots are captured with
`webContents.capturePage`.

## Layout

```
main.js              main process: window, CSP, navigation blocking, IPC, selftest hook
preload.js           contextBridge: window controls, open folder, clipboard (window.dragBridge)
selftest.js          screenshot tour used by `npm run selftest`
renderer/index.html  markup (no inline scripts or styles: strict CSP)
renderer/styles.css  the whole visual system, fonts included with @font-face
renderer/app.js      UI logic and event wiring
renderer/mock-api.js the full window.drag API with fake data
renderer/assets/     Unbounded + Hanken Grotesk (SIL OFL) and their licenses
```

## Security

`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, no webview,
no navigation, no `window.open`, strict CSP, all requests except the bundled
files blocked. There is no telemetry; updates are opt-in via GitHub Releases in
the installed build. The only allowed remote image origin is
`https://textures.minecraft.net`.

## Replacing the mock

`preload.js` exposes `window.dragBridge` with `hasCore = false` plus the window
controls. `contextBridge` freezes that object, so `renderer/mock-api.js` makes a
plain `window.drag` from the bridge and the mock, and the UI only calls
`window.drag`. To wire the real core, expose the full API as `window.drag` with
`hasCore: true`; the mock then steps aside. The renderer only ever calls the API
from `.agents/00-CONTRACT.md` section 5.
