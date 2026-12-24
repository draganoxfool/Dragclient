# Cosmetics

Drag Client cosmetics are local. Every cosmetic is built into the mod, works
offline, and is shown only to you. There is no store, no rank and no cosmetic
server, so nothing is locked and other players' cosmetic loadouts are not
downloaded.

## Where they live

- Definitions: `core/src/main/java/dev/dragclient/core/cosmetic/`
  (`CosmeticCatalog`, `CapeStyles`, `HeadCosmetics`, `WingsCosmetic`,
  `AuraCosmetic`). The Java catalogue is the single source of truth: the
  launcher never re-implements cosmetic geometry.
- Launcher preview assets (generated): `launcher-app/renderer/cosmetics/`.
  It contains `catalog.json`, `meshes/<id>.bin.gz` (+ `<id>.anim.bin.gz` for
  animated cosmetics) and `capes/<id>.png` / `<id>.face.png`.
- Your loadout: `.minecraft/dragclient/cosmetics.json` (the launcher uses
  `%APPDATA%\.dragclient\instances\1.8.9\dragclient\cosmetics.json`).
- Textures and shaders: `core/src/main/resources/assets/dragclient/`.

## Launcher preview

The Cosmetics tab shows all 44 built-in items (20 capes and 24 mesh cosmetics)
with the tabs **All**, **Capes**, **Wings**, **Head** (hats, halos, bandanas)
and **Auras**. Tiles show the rarity chip and, for seasonal items, the season
name. Nothing has a locked state. Previews are generated once and loaded
lazily as tiles scroll into view.

The 3D stage and tiles are rendered by `launcher-app/renderer/figure3d.js`
from the generated files using `launcher-app/renderer/cosmetic-format.js`:

- Geometry comes only from the exported mesh quads; skin/cape geometry ports
  `PlayerFigure.java` in the launcher.
- Colours are the exported default-colour ARGB values. The launcher accent does
  not recolour cosmetics in the preview.
- Emissive quads are unlit. Other quads use two-light shading from normals
  computed in JavaScript. Quads with any alpha below 255 are drawn after opaque
  quads, sorted back to front, without depth writes.
- The preview shows your own account skin, downloaded via the Rust backend, when
  **Settings -> Show my skin in previews** is on (the default). If you are
  signed out/offline, have no skin, or turn the setting off, it uses a neutral
  64 x 64 skin generated in JavaScript. No Mojang skin textures are bundled.
  Catalog thumbnails always use the neutral mannequin, matching the in-game
  cosmetic screen.

### Generated files

`CosmeticExporter` (`core/src/main/java/dev/dragclient/core/tools/CosmeticExporter.java`)
writes the static files committed under `launcher-app/renderer/cosmetics/`:

- Meshes: gzip of little-endian `DCM1` header
  (`u8 flags`, `u8 loopMode`, `u16 frameCount`, `f32 fps`, bounds, `f32 headroom`,
  frame 0); animations: gzip of `DCA1` followed by frames 1..frameCount-1.
  Each frame is `u16 quadCount` and per quad `u8 flags` (bit 0 emissive) plus
  four vertices `(i16 x, i16 y, i16 z, u32 ARGB)`, coordinates quantized as
  `round(coord * 64)`.
- Capes: an 88 x 68 vertical strip of 24 frames at 15 fps plus an 80 x 128 face
  image.
- `catalog.json`: schema `version: 1`, `items` in `CosmeticCatalog` order with
  metadata, rarity, season, group and file paths/hashes; `generatedBy`; a
  SHA-256 for every generated file. There are no timestamps, so exports are
  deterministic. All 86 files together stay under 6 MB.

Animated cosmetics loop when a loop is found, otherwise ping-pong. Larger
meshes (> 900 quads) are capped at 16 frames @ 10 fps; the other animated
meshes use 24 frames @ 12 fps (with shorter detected loops using their own
frame count).

Regenerate and verify from the repository root:

```bash
./gradlew :core:exportCosmetics
./gradlew :core:exportCosmetics --args=--check
node --test launcher-app/tools/cosmetics.test.js
```

CI runs the `--check` export and the Node preview tests.

## Add a built-in cosmetic

1. Add its style in the matching class (cape, head, wings or aura).
2. Register it in `CosmeticCatalog` with an id, name, description, rarity and
   default colour.
3. Optional: give it a season, so it is listed first during that window.
4. Regenerate the launcher preview files with
   `./gradlew :core:exportCosmetics` and commit them.
5. Build: `./gradlew :core:test` then `./gradlew :platform:v1_8_9:build`.

Seasons use fixed UTC dates in `Season.java`. A seasonal cosmetic is listed
first while its season is active; the rest of the year it stays in the list.
The launcher catalog keeps the season metadata so seasonal tiles can show the
season name.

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

The launcher preserves `colors`, `chroma` and unknown keys when you equip or
remove a cosmetic; preview colours use the exported defaults, not the saved
custom colours.

There is nothing to deploy and no server to run.
