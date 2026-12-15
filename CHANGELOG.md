# Changelog

## Unreleased

- Optional mods: OptiFabric 2.3.6 and OptiFine 1.8.9 HD U M5 are in the
  optional mod list. Both are off by default and checked against pinned
  checksums.

## 1.0.0

First release.

- 96 modules in HUD, PvP, Visual, Utility and Social, with a draggable HUD.
- Seven themes, true black glass, white accent by default.
- Local cosmetics, profiles, onboarding, tray mode and account refresh.
- Optional Discord Rich Presence. Off by default. Local IPC only, no bot or
  token. Settings are live and the card clears when the game closes.
- Optional automatic updates in the installed launcher. Off by default. It
  checks GitHub Releases every six hours, shows the download progress and
  installs the signed release when the launcher closes. The portable exe and
  development builds check but do not update.
- Maintenance: reinstall the bundled mod jar, reinstall the launcher from the
  latest release (checksum checked), or uninstall the launcher and the mod.
- New launcher screenshots and docs.

Known gaps:

- The build is unsigned, so Windows SmartScreen warns and the automatic update
  runs an unsigned installer that is checked against the release checksum file
  only.
- Users must supply their own Microsoft app ID.
- Discord art assets are not uploaded yet.
