# Discord Rich Presence

Drag Client can show a card on your Discord profile while you play. It is **off
by default**. It talks only to the Discord desktop app on your own computer
through Discord's local IPC pipe or socket. There is no bot, no token, no HTTP
request and no Drag Client server.

## Turn it on

1. Open the in-game menu (right shift) and go to **Social**.
2. Enable **Discord Rich Presence**.
3. The Discord **desktop** app must be running. Browser Discord does not work.

The Application ID is already set. Fork owners can change it in the module
settings or in `DiscordConfig.APPLICATION_ID`.

## What is sent

Only the fields you enable in the module settings:

- the game version (1.8.9 or 1.21.4),
- the state: menu, singleplayer or multiplayer,
- elapsed time since the game started,
- the server name or address, only when **Show Server** is on,
- the game mode, only when **Show Game Mode** is on and the sidebar shows it,
- current/max players, only when **Show Player Count** is on,
- your custom text, if set.

Usernames, chat, coordinates, inventory and other players are never sent.

Always hidden, even with Show Server on: localhost, LAN worlds, private IP
ranges, and every host on your block list or in
`dragclient/discord-servers.json`.

## Card assets

Upload these images to the Discord application's Rich Presence art assets:

| Key | Use |
| --- | --- |
| `drag_logo` | large image |
| `drag_v189` | small image, 1.8.9 |
| `drag_v1214` | small image, 1.21.4 |

A missing asset is not fatal: Discord shows a `?` placeholder for the large image
and omits the small badge, while the text, timer and player count still work.
The current "Drag Client" application has no art assets uploaded yet, so the
card is text-only until the three keys above exist.

## Settings

All settings apply live, without restarting the game:

- Show Game Version, Show State, Show Elapsed Time
- Show Server, with Server Name / Server Address / Hidden
- Show Game Mode, Show Player Count, Custom Status
- Blocked Servers (comma separated)
- Application ID and IPC Path Override

`discord-servers.json` in the client data folder maps hosts to friendly names
and adds blocked hosts. Delete it to go back to the built-in list.

## Troubleshooting

- **Nothing appears**: start the Discord desktop app, then enable the module
  again. It reconnects by itself with a capped backoff. If Discord only shows
  its own "Playing Drag Client" detection, the module is still off or the game
  is running an older jar; restart the game after updating.
- **Windows transport**: the card is sent over Discord's local named pipe. The
  pipe uses overlapped reads, so waiting for Discord never blocks an update.
- **Windows and Administrator**: Discord and the game must run at the same
  privilege level. Do not run one as Administrator and the other normally.
- **Linux snap or flatpak**: the socket sits in a sandbox. Set **IPC Path
  Override** to the real `discord-ipc-0` path.
- **Invalid Application ID**: the module shows a warning and stays off. The ID
  must be 17 to 20 digits.

## Current test status

Checked on Windows with the real Discord desktop app through the production
`DiscordRpc` on Java 8 (the runtime the launcher ships): the handshake is
accepted, one `SET_ACTIVITY` sets the card (name, details, state, timer, party),
an unchanged card is not sent again, and stopping the module clears the card.
Unit tests cover the frame codec, application-id validation, address
normalisation, the always-on privacy rules, every display mode, the Hypixel
Bedwars parser, change-only sending and reconnect/clear through a fake pipe.

Not verified on this machine: the in-game overlay with both jars, a live
Hypixel Bedwars sidebar, and Linux/macOS transports. The card's logo and
version badge need the art assets uploaded (see above).
