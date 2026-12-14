# Discord art assets

Upload these three files to the **Drag Client** Discord application
(`1581612258440781967`). All three are 1024×1024 PNGs.

## Steps

1. Open <https://discord.com/developers/applications> and select **Drag Client**.
2. Go to **Rich Presence** → **Art Assets**.
3. Click **Add Image(s)** and upload each file below.
4. Set the **key** to exactly the filename without `.png` (lowercase, underscores).
5. Save changes, then fully restart Discord and the game.

| File to upload | Asset key to type | Where it shows |
| --- | --- | --- |
| `drag_logo.png` | `drag_logo` | large image on the card |
| `drag_v189.png` | `drag_v189` | small badge, Minecraft 1.8.9 |
| `drag_v1214.png` | `drag_v1214` | small badge, Minecraft 1.21.x |

The keys must match the code in
`core/src/main/java/dev/dragclient/core/discord/DiscordConfig.java`:

```java
LARGE_IMAGE = "drag_logo";
SMALL_IMAGE_189 = "drag_v189";
SMALL_IMAGE_1214 = "drag_v1214";
```

Until the assets are uploaded, Discord draws a `?` for the large image and
omits the small badge; the card text, timer and player count still work.

Newly uploaded assets can take a few minutes to appear. Restart Discord if they
do not show up.
