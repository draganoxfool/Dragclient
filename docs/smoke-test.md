# Manual smoke test

Run this on a clean Windows 10/11 x64 machine (or VM) before publishing a
release. Automated tests cannot replace a real launch.

## Launcher

- [ ] Install `Drag Client_<version>_x64-setup.exe` to a fresh folder and start it.
      Windows SmartScreen shows the publisher name when the build is signed.
- [ ] First run: create an offline account; confirm the welcome dialog and
      Play tab show version `1.8.9` and the expected mod count.
- [ ] Open Settings → Logs folder: the folder opens and contains the game log
      files; no access token appears in `launcher.log`.
- [ ] Toggle a module in Mods; close and reopen the launcher; the toggle stays.
      Switch or create a profile and confirm its modules are separate.
- [ ] Settings → Check now reports the current version. Installed build only:
      turn on automatic updates and confirm it reports Off/latest without
      downloading when already current.
- [ ] Cosmetics tab shows 44 tiles, All/Capes/Wings/Head/Auras tabs filter them,
      rarity/season chips render, thumbnails load as tiles scroll, and dragging
      the 3D stage turns the figure wearing the equipped items.
- [ ] With **Show my skin in previews** on, a signed-in Microsoft account's skin
      appears in the 3D stage; turning it off switches to the neutral generated
      skin and does not download a skin.
- [ ] Window controls work: drag on the top bar, minimize, maximize, close, UI scale.
- [ ] Tray icon: click opens the window; Quit closes the launcher. A second launch focuses the first window.
- [ ] While Minecraft runs the window hides to the tray and comes back on exit.

## Microsoft sign-in (needs a configured, approved app ID)

- [ ] Add Microsoft account: the device code and link appear, sign-in finishes
      in the browser, and the account appears without tokens in any log.
- [ ] Play online with that account; the session refreshes after expiry.
- [ ] Cancel sign-in and confirm the launcher returns to the accounts dialog.

## In-game

- [ ] Press Play on a fresh data folder: vanilla 1.8.9, Java 8 and Legacy
      Fabric download, then Minecraft opens with Drag Client in the mod list.
- [ ] Start a single-player world: default HUD renders, F key opens the mod
      menu, toggling a module works, and the HUD editor can drag/resize.
- [ ] Check a performance module, the theme switcher and the Discord card
      (off by default, on with Discord running).
- [ ] Quit the game: launcher returns from the tray and reports closed; logs
      contain no session token.

## Release checks

- [ ] `SHA256SUMS.txt` matches `certutil -hashfile <file> SHA256` for every
      asset.
- [ ] `gh attestation verify <file> --repo <owner>/<repo>` succeeds.
- [ ] Installer uninstall removes the app and, when selected, the mod jar and
      launcher data.
