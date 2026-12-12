# UI agent session notes (agent/ui)

Worktree: `D:/Python/drag-ui`. The UI agent owns the repo-wide rebrand + license
files, `launcher-app/` except `core/`, and this file. The core agent owns
`launcher-app/core/`.

## Status

- Step 1 scaffold: done.
- Step 2 UI against the mock API: done and visually checked.
- Step 3 rebrand: done (Java packages moved to `dev.dragclient`, mod id
  `dragclient`, config paths, docs, workflows, logo, NOTICE, THIRD_PARTY).
- Step 4 network removal: done. `server/`, `MONETIZATION.md`, `ApiClient`,
  `RemoteCatalog`, `Entitlements` sync and online features are gone. Cosmetics
  are local only.
- Step 5 old Java launcher: removed from `settings.gradle` and deleted.
- Step 6 build: `:platform:v1_8_9:build` passes and writes
  `dragclient-1.8.9-0.1.7-beta.jar`.

## What exists

`launcher-app/` is a plain-JS Electron app (no bundler) that renders the
`Design/drag-launcher.html` spec at 1120x700, frameless, transparent, with hard
security defaults (`contextIsolation`, `sandbox`, no node in the renderer,
strict CSP, navigation and `window.open` blocked).

The preload exposes a frozen `window.dragBridge` with native window controls and
`hasCore: false`. `renderer/mock-api.js` builds a plain `window.drag` from that
bridge and fake data (13 mods, 5 cosmetics, 2 accounts, simulated install and
Microsoft device-code flow). **Do not use `Object.assign(window.drag, ...)` in
the preload/renderer**: contextBridge freezes the object and the assignment
fails silently. The full API goes on `window.drag` with `hasCore: true` when the
core is wired; the mock then leaves it alone.

## Verification

`npm run selftest` writes 13 screenshots to `launcher-app/selftest/` (ignored by
git) and logs the DOM state after each step. The current run shows all tabs, both
accent presets, both dialogs, the memory dropdown, and the
installing/launching/playing/error states, with the expected status text.

Screenshots lag on a transparent window, so the selftest settles two animation
frames, waits 500 ms, discards one capture and captures again. Keep that
pattern when adding steps.

Fixed after the visual review:

- Phantom scrollbars inside the settings group and modals (the 1px glass
  highlight extended the scroll area; `.g.rows::before` and `.modal::before` now
  use `inset: 0`).
- The memory dropdown flips above the field when it would leave the window.
- Escape closes the dropdown.
- Play error: the Play button is hidden, the sentence appears once in the error
  box, and the status line says `Minecraft 1.8.9. Could not start.`

Known cosmetic point: the account dialog's first focus (Close) shows the
keyboard focus ring after Escape was used; that is expected focus-visible
behavior, not a layout bug.

## Rebranch details

- Logo: `logo.svg` (the design's D mark), `logo-256.png`, `icon-128.png`,
  `icon.ico` (16-256 px). The in-game icon is copied to both platform resource
  folders as `assets/dragclient/icon.png`; do not add it to `core` resources
  too, or `processResources` fails with a duplicate entry.
- NOTICE has the required upstream sentence and our copyright line.
  `THIRD_PARTY.md` lists Electron, both OFL fonts, Gradle, Loom, Loader, JUnit.
- Kept the upstream repo URL `https://github.com/XonistReal/coolclient` where it
  is attribution (source link, fabric.mod.json, TRADEMARKS.md). Everything else
  is Drag Client.
- Removed tests for deleted server code (`CatalogSyncTest`, `RemoteCatalogTest`,
  `GivenCosmeticsTest`). `SeasonalCosmeticsTest` now checks dates only.

## Safety skim

- Outbound hosts in the mod: none beyond Minecraft, Mojang, Legacy Fabric and
  player skins; the API client and catalog downloader are deleted.
- Launcher: no auto-updater, no telemetry, no `window.open`, navigation blocked.
  The renderer CSP allows only `textures.minecraft.net` as a remote image host.
- No bundled binaries: only the two OFL variable fonts are committed.
- No token logging; the mock never touches real accounts.

## Known requests for other agents

- `launcher-app/core/` (core agent) still contains its own naming and will be
  merged separately; it was not edited here. The integration agent should check
  that it writes `%APPDATA%\\.dragclient` and the `dragclient-*.jar` name.
- Packaging (electron-builder, code signing) is not done; that is integration
  work.

Reminder: `write_file`/`str_replace` need absolute `/d/Python/drag-ui/...` paths;
relative paths land in the main worktree `D:/Python/Drag`.
