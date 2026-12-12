# UI agent session notes (agent/ui)

Worktree: `D:/Python/drag-ui`. The UI agent owns the repo-wide rebrand + license
files, `launcher-app/` except `core/`, and this file. The core agent owns
`launcher-app/core/`.

## Status

- Step 1 scaffold: done.
- Step 2 UI against the mock API: done and visually checked.
- Steps 3-6 (rebrand, network removal, launcher module removal, safety skim):
  not started.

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

## Next step (step 3, rebrand)

1. Replace user-facing Cool Client/CoolClient/coolclient with Drag Client /
   DragClient / dragclient; move Java package dirs `dev.coolclient` ->
   `dev.dragclient`; update config, property, asset paths, README, workflows.
2. New mark from the design: `logo.svg`, 256px PNG, `.ico`.
3. Keep GPL-3.0, LICENSE and upstream headers; add our copyright line; add
   `NOTICE` with exactly: `Drag Client is a fork of Cool Client by XonistReal,
   licensed under GPL-3.0.`; add `THIRD_PARTY.md` (Unbounded, Hanken Grotesk,
   Electron, and the rest).
4. Do not touch `launcher-app/core/`.
5. Commit at the end of the step.

Reminder: `write_file`/`str_replace` need absolute `/d/Python/drag-ui/...` paths;
relative paths land in the main worktree `D:/Python/Drag`.
