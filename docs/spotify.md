# Spotify

The Spotify module shows what is playing and lets you control it from the game.
It uses the Spotify Web API with Authorization Code + PKCE. No client secret is
used or stored: only your own public Client ID.

## Setup

1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard)
   and create an app. Any name and description works.
2. In the app settings, add this exact Redirect URI:

   ```
   http://127.0.0.1:24816/callback
   ```

   It must use `127.0.0.1`, not `localhost`. The port is fixed and matches the
   temporary local server the client starts for login.
3. Select **Web API** access, save the app, and copy its **Client ID**.
   Do not create or enter a client secret.
4. In game, open the mod menu (Right Shift by default) and enable **Spotify**.
5. Open the Spotify module settings and paste the Client ID into
   **Spotify Client ID**.
6. Press **Log in with browser** in the same settings page. The client starts a
   small local server on `127.0.0.1:24816`, opens Spotify in your browser and
   also copies the login link to your clipboard. After you approve access, the
   local server stops by itself.
7. Press **Log out / Unlink** at any time to remove the stored tokens.

Tokens are saved in `<dragclient config folder>/spotify-tokens.json` with
user-only permissions where supported. They are never logged, committed or
sent anywhere except to Spotify. Album art is cached in
`<dragclient config folder>/cache/spotify/`.

The module needs a Spotify account. Playback control (play/pause, next,
previous, volume, shuffle, repeat) needs Spotify Premium. Without Premium the
card stays visible and read-only, and the client shows a friendly message.

## Playback

Spotify must be open and active on a device (desktop app, phone, web player or
speaker). Start playback on that device first. If no device is active, the card
shows "Open Spotify on a device".

## Keybinds

Each control has its own keybind in the Spotify module settings. Defaults do not
use any vanilla Minecraft binding:

| Control | Default key |
| --- | --- |
| Play / Pause | F6 |
| Previous track | F7 |
| Next track | F8 |
| Volume down | F9 |
| Volume up | F10 |
| Shuffle on/off | Home |
| Repeat off -> context -> track | End |

The module keybind (unbound by default) still turns the whole module on or off.
Keybinds work in game while no screen is open.

## HUD settings

- **Show Album Art**, **Show Progress Bar**, **Show Controls**
- **Accent Color** (default white), **Background Opacity** (default 65%)
- **Blur Behind** for frosted glass

Position and scale use the normal HUD editor (drag the card, scroll to resize).
In the HUD editor, hold **Shift** and click the buttons on the card to use them
with the cursor free.

## Limitations

- Controls need Spotify Premium. Free accounts see the card read-only.
- Volume and shuffle depend on the active device. Some devices (TVs, consoles)
  do not support volume control.
- One singing account at a time, and one active device chosen by Spotify.
- The redirect URI port is fixed at 24816. If that port is busy, close the
  other login window or app and try again.
