# Privacy

Drag Client has no server of its own. It does not collect telemetry, analytics or
crash reports, and it never uploads your settings, cosmetics or account tokens.

## What stays on your PC

- Launcher settings in `%APPDATA%\.dragclient\launcher.json`.
- Accounts in `%APPDATA%\.dragclient\accounts.json`; tokens are encrypted.
- The game directory `%APPDATA%\.dragclient\instances\1.8.9\`, including
  `mods\`, `dragclient\cosmetics.json`, `dragclient\waypoints.json` and
  `dragclient\profiles\`.
- Your own account's skin, validated and cached in `%APPDATA%\.dragclient\skin-cache\`
  only when "Show my skin in previews" is on.

Cosmetics and waypoints are local. Other players do not receive them, and Drag
Client does not fetch other players' cosmetics. Your own skin is downloaded from
`textures.minecraft.net` for the launcher preview only; turn off "Show my skin in
previews" to use the neutral preview skin without downloading it.

## Network use

The launcher and the mod only contact servers needed to install and play
Minecraft:

| Host | Why |
|---|---|
| Mojang / Minecraft services | version files, libraries, assets, Java runtime, login |
| Legacy Fabric and Fabric Maven | the mod loader |
| Microsoft and Xbox Live | Microsoft sign-in |
| `textures.minecraft.net` | player skins |
| `api.github.com` and GitHub Releases | update check and launcher reinstall, only when you turn on updates or press Reinstall |

Microsoft sign-in happens on Microsoft's own pages. Your password never reaches
Drag Client. Drag Client never sends your Microsoft or Minecraft token to any
server of its own, because it has none.

Your IP address reaches those hosts as with any web request. Nothing is logged
by Drag Client.

## Data the game sends

Playing on a Minecraft server sends what that server normally receives (name,
UUID and game traffic). That is between you and that server.

## Reporting a problem

Open an issue in this repository. Do not post tokens, account files or full logs
that contain them.
