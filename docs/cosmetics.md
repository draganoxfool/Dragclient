# Cosmetics

Drag Client cosmetics are local. Every cosmetic is built into the mod, works
offline, and is shown only to you. There is no store, no rank and no cosmetic
server, so nothing is locked and other players' cosmetic loadouts are not
downloaded.

## Where they live

- Definitions: `core/src/main/java/dev/dragclient/core/cosmetic/`
  (`CosmeticCatalog`, `CapeStyles`, `HeadCosmetics`, `WingsCosmetic`,
  `AuraCosmetic`).
- Your loadout: `.minecraft/dragclient/cosmetics.json` (the launcher uses
  `%APPDATA%\.dragclient\instances\1.8.9\dragclient\cosmetics.json`).
- Textures and shaders: `core/src/main/resources/assets/dragclient/`.

## Add a built-in cosmetic

1. Add its style in the matching class (cape, head, wings or aura).
2. Register it in `CosmeticCatalog` with an id, name, description, rarity and
   default colour.
3. Optional: give it a season, so it is listed first during that window.
4. Build: `./gradlew :core:test` then `./gradlew :platform:v1_8_9:build`.

Seasons use fixed UTC dates in `Season.java`. A seasonal cosmetic is listed
first while its season is active; the rest of the year it stays in the list.

## Loadout format

`cosmetics.json` stores the equipped cosmetic per slot plus the chosen colour
and chroma flag:

```json
{
  "loadout": {
    "CAPE": { "id": "cape_aurora", "color": 4294967295, "chroma": false }
  },
  "showOwn": true
}
```

There is nothing to deploy and no server to run.
