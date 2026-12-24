# Launcher real cosmetics - progress

Branch: `feat/launcher-real-cosmetics`

## S1 - Exporter skeleton and recording renderer

### Changes
- Added `core/src/main/java/dev/dragclient/core/tools/RecordingModelRenderer.java`: `ModelRenderer` implementation that stores vertices as float x, y, z + int ARGB and an emissive flag per quad, keeping a column-major 4x4 matrix stack with post-multiplied translate/rotate/scale (same math as `platform/v1_8_9/.../ModelRenderer189`). Ignores u, v and normals.
- Added `core/src/main/java/dev/dragclient/core/tools/CosmeticExporter.java`: CLI skeleton with optional `--check` and output folder (default `launcher-app/renderer/cosmetics`). `--check` exports to a temp folder, compares every file byte for byte and exits with code 1 on any difference. S1 writes 0 files (meshes in S2, capes/catalog in S3).
- Added `exportCosmetics` JavaExec task in `core/build.gradle` (mainClass `dev.dragclient.core.tools.CosmeticExporter`, args `launcher-app/renderer/cosmetics`, working dir repo root).
- Added JUnit test `core/src/test/java/dev/dragclient/core/cosmetic/RecordingModelRendererTest.java`: renders `hat_horns` into `RecordingModelRenderer` and into a direct quad-counting `ModelRenderer`, asserts the quad counts match and every quad has 4 vertices.

### Checks

`$env:JAVA_HOME="D:\Python\Drag\.tools\jdk21"; .\gradlew.bat :core:build --console=plain`

```
Starting a Gradle Daemon, 1 incompatible Daemon could not be reused, use --status for details

> Configure project :platform:v1_21_4
Fabric Loom: 1.16.3

> Configure project :platform:v1_8_9
Fabric Loom: 1.16.3
Legacy Looming: 1.16.1

> Task :core:compileJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processResources UP-TO-DATE
> Task :core:classes
> Task :core:jar
> Task :core:assemble

> Task :core:compileTestJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processTestResources NO-SOURCE
> Task :core:testClasses
> Task :core:test
> Task :core:check
> Task :core:build

[Incubating] Problems report is available at: file:///D:/Python/Drag/build/reports/problems/problems-report.html

BUILD SUCCESSFUL in 47s
5 actionable tasks: 4 executed, 1 up-to-date
```

`$env:JAVA_HOME="D:\Python\Drag\.tools\jdk21"; .\gradlew.bat :core:test --tests dev.dragclient.core.cosmetic.RecordingModelRendererTest --console=plain --rerun-tasks`

```
> Configure project :platform:v1_21_4
Fabric Loom: 1.16.3

> Configure project :platform:v1_8_9
Fabric Loom: 1.16.3
Legacy Looming: 1.16.1

> Task :core:compileJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processResources
> Task :core:classes

> Task :core:compileTestJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processTestResources NO-SOURCE
> Task :core:testClasses
> Task :core:test

[Incubating] Problems report is available at: file:///D:/Python/Drag/build/reports/problems/problems-report.html

BUILD SUCCESSFUL in 7s
4 actionable tasks: 4 executed
```

Export task smoke run:

`.\gradlew.bat :core:exportCosmetics --console=plain`

```
> Task :core:exportCosmetics
Exported 0 file(s) to launcher-app\renderer\cosmetics

BUILD SUCCESSFUL in 1s
```

`.\gradlew.bat :core:exportCosmetics --args=--check --console=plain`

```
> Task :core:exportCosmetics
Cosmetics export matches committed files (0 file(s))

BUILD SUCCESSFUL in 1s
```

### Notes
- Gradle works with the repo-local JDK 21 (`D:\Python\Drag\.tools\jdk21`); no javac fallback needed.
- Unrelated working-tree files (`README.md`, `docs/spotify.md`, `SpotifyAuth.java`, `SpotifyClient.java` on the previous branch) were not touched; `knownbugs.md`, `drag_icon.png`, `drag_logo.png`, `package.json`, `package-lock.json` remain untracked and uncommitted.
- Nothing PENDING for S1.

### Status
DONE.

## S2 - Meshes

### Changes
- `CosmeticExporter` now exports every non-cape cosmetic into `launcher-app/renderer/cosmetics/meshes/<id>.bin.gz` and animated ones into `<id>.anim.bin.gz` (little-endian `DCM1` / `DCA1`, gzip-compressed).
- Header: flags bit0 = `c.animated`, loopMode (0 loop / 1 pingpong), frameCount, fps, union bounds over all frames, `c.headroom()`, then frame 0. Frames: u16 quadCount, quads with u8 flags (bit0 emissive), 4 vertices as i16 x/y/z = `round(coord * 64)` (assert `|coord| < 500`) and u32 ARGB.
- Sampling: every mesh is captured by `RecordingModelRenderer` via `c.render(recorder, ctx, c.defaultColor)` with `ctx.white = 1`, `ctx.self = true`, `ctx.age = seconds * 20f`.
- Loop detection: tries lengths 0.50 s to 6.00 s in 0.05 s steps against frame 0 (only when quad counts match; positions within 0.4% of the mesh diagonal and colours within 3 per channel; emissive flags equal). First match gives loopMode 0, fps 12 (10 when frame-0 quads > 900), `frameCount = round(length * fps)`. No match gives loopMode 1 (pingpong) sampled at the D2 rate: 24 frames at 12 fps, or 16 frames at 10 fps for > 900 quads. Non-animated cosmetics get 1 frame, fps 0.
  - Found loops: `hat_catears` 0.50 s (6 frames), `wings_butterfly` 1.00 s (10 frames at 10 fps), `bandana_*` 1.25 s (15 frames at 12 fps), `hat_crown` 1.40 s (14 frames at 10 fps). All other animated meshes use the pingpong fallback.
  - Note: `hat_catears` has a rest pose at both t=0 and t=0.5 s, so the first-match rule loops the twitch every 0.5 s instead of the in-game 4.3 s cadence. This is what the specified first-length rule produces; flagging it as a visual cadence risk.
  - Decision note: the S2 sentence "24 frames over 3 s" conflicts with D2 ("24 frames at 12 fps; > 900 quads: 16 frames at 10 fps"). D2 was treated as authoritative for frame counts and fps; pingpong spans 2 s / 1.6 s at those rates.
- Budget: meshes are encoded in memory; if the total exceeds D2's 6 MB budget the largest animated mesh has its fps/frame count halved step by step (keeping the loop length or pingpong span, never dropping quads) until it fits. The current export fits without any reduction.
- Stale files in `meshes/` are removed on regeneration.
- Added `core/src/test/java/dev/dragclient/core/tools/CosmeticExportTest.java`:
  - `exportIsDeterministic`: exports the whole set twice into temp folders and compares every relative path and SHA-256 hash.
  - `exportedMeshesDecodeAndFitBudget`: decodes every `.bin.gz` / `.anim.bin.gz` with a test-side little-endian decoder, checks magic/flags/loopMode/frameCount/fps/headroom/bounds, re-renders every frame directly and compares every quad, emissive flag, quantized vertex and ARGB, verifies the file set, prints the table and asserts total bytes <= budget.
- Randomness check: `java.util.Random`, `Math.random`, current time and UUID were searched in `core/.../cosmetic/*.java` and `core/.../cosmetic/model/*.java`; none exist. `AuraCosmetic` uses the pure `Noise.hash`, and the determinism test confirms byte-identical output.

### Checks

`$env:JAVA_HOME="D:\Python\Drag\.tools\jdk21"; .\gradlew.bat :core:build --console=plain`

```
> Configure project :platform:v1_21_4
Fabric Loom: 1.16.3

> Configure project :platform:v1_8_9
Fabric Loom: 1.16.3
Legacy Looming: 1.16.1

> Task :core:compileJava UP-TO-DATE
> Task :core:processResources UP-TO-DATE
> Task :core:classes UP-TO-DATE
> Task :core:jar
> Task :core:assemble

> Task :core:compileTestJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processTestResources NO-SOURCE
> Task :core:testClasses
> Task :core:test
> Task :core:check
> Task :core:build

[Incubating] Problems report is available at: file:///D:/Python/Drag/build/reports/problems/problems-report.html

BUILD SUCCESSFUL in 12s
5 actionable tasks: 3 executed, 2 up-to-date
```

`.\gradlew.bat :core:test --tests dev.dragclient.core.tools.CosmeticExportTest --console=plain --rerun-tasks`

```
> Configure project :platform:v1_21_4
Fabric Loom: 1.16.3

> Configure project :platform:v1_8_9
Fabric Loom: 1.16.3
Legacy Looming: 1.16.1

> Task :core:compileJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processResources
> Task :core:classes

> Task :core:compileTestJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processTestResources NO-SOURCE
> Task :core:testClasses
> Task :core:test

[Incubating] Problems report is available at: file:///D:/Python/Drag/build/reports/problems/problems-report.html

BUILD SUCCESSFUL in 8s
4 actionable tasks: 4 executed
```

(The decoder test's printed table is in `core/build/test-results/test/TEST-dev.dragclient.core.tools.CosmeticExportTest.xml` and matches the exporter table below; JUnit reports 2 tests, 0 failures.)

`.\gradlew.bat :core:exportCosmetics --console=plain`

```
> Task :core:exportCosmetics
id                    quads frames     bytes
hat_pilgrim             144      1      1582
hat_turkey              424     24     47453
aura_leaves              14     24      8947
wings_dragon            162     24     45363
wings_angel             304     24    108628
wings_demon             330     24     84761
wings_butterfly        1304     10    118126
wings_energy            304     24    114268
halo_gold              1272     16    215267
halo_aurora            1272     16    215257
halo_crimson           1272     16    215252
hat_crown              1328     14    186335
hat_tophat              316      1      3609
hat_witch               280     24     15316
hat_catears              16      6       901
hat_horns               208      1      3314
bandana_red             148     15      4748
bandana_black           148     15      4729
bandana_aurora          148     15      4749
aura_sparkle            576     24    105192
aura_flame              984     16    157266
aura_snow              1008     16    194910
aura_hearts             480     24     94917
aura_orbit              246     24     66846
TOTAL 2017736 bytes (budget 6291456 bytes)
Exported 45 file(s) to launcher-app\renderer\cosmetics

BUILD SUCCESSFUL in 2s
```

`.\gradlew.bat :core:exportCosmetics --args=--check --console=plain`

```
> Task :core:exportCosmetics
Cosmetics export matches committed files (45 file(s))

BUILD SUCCESSFUL in 2s
```

### Notes
- 45 files, 2,017,736 bytes (~1.92 MiB) of meshes, well inside the 6 MB budget; capes and `catalog.json` are S3 and will need to fit in the remaining ~4.2 MB.
- Nothing PENDING for S2.

### Status
DONE.

## S3 - Capes, catalog and CI

### Changes
- `CosmeticExporter` now also exports all capes:
  - `capes/<id>.png`: vertical strip, 24 frames at 15 fps, each frame an 88 x 68 top-left crop of the painted 256 x 128 `CapeTextures.paint` texture (outer face, inner face, edges and the 88 x 68 cape region, no elytra). Only the outer-face/edge region is cropped; 88 = 22 * 4 and 68 = 17 * 4.
  - `capes/<id>.face.png`: 80 x 128 still outer face sampled at `t = 1f` with `CapeStyle.sample((x + 0.5) / 80, (y + 0.5) / 128, 1f, defaultColor) | 0xFF000000`.
  - Both PNGs use deterministic `ImageIO` encoding (no timestamps or ancillary text chunks).
- `catalog.json` written at the root of the cosmetics folder:
  - `version: 1`, `generatedBy: "core/src/main/java/dev/dragclient/core/tools/CosmeticExporter.java"`, `items` in `CosmeticCatalog` order.
  - Every item carries `id`, `name`, `description`, `type` (`CAPE`, `WINGS`, `HAT`, `HALO`, `BANDANA`, `AURA`), `category` (lowercase plural from `CosmeticType.displayName`), `group` (`capes`, `wings`, `head`, `auras`), `rarity`, `rarityName`, `rarityColor`, `unlock`, `unlockName`, `unlockColor`, `defaultColor` (`#RRGGBB`), `tintable`, `animated`, and `season` (null, or `{id, name, color, from, to, chip}`).
  - File references carry `path` and a lowercase hex `sha256` of the exact bytes: mesh items have `mesh` and (when animated) `anim`; capes have `cape.strip` (`width: 88`, `height: 68`, `frames`, `fps`) and `cape.face` (`width: 80`, `height: 128`).
  - No timestamps, UUIDs, absolute paths or locale-dependent formatting.
- Budget now counts meshes + capes + `catalog.json` together (D2 6 MB). The reduction loop can halve the frame rate/count of the largest animated mesh or cape (preserving duration) until everything fits; currently no reduction is needed.
- Stale files in `capes/` (and `meshes/`) are removed on export.
- Generated files: 86 total = 45 mesh files + 40 cape PNGs + `catalog.json`, 5,241,034 bytes (~5.00 MiB), under the 6,291,456 byte budget.
- Added `.github/workflows/ci.yml` step `Check generated cosmetic previews`: `./gradlew :core:exportCosmetics --args=--check`.
- Extended `CosmeticExportTest` with `exportedCapesAndCatalogAreValid`: validates catalog metadata against `CosmeticCatalog`, sha256 of every referenced file, no unreferenced files, PNG dimensions, sampled strip frames against direct `CapeTextures.paint`, all face pixels against `CapeStyle.sample`, and the total all-files budget. Existing `exportIsDeterministic` now also covers capes and `catalog.json` (byte-identical across two exports).

### Checks

`$env:JAVA_HOME="D:\Python\Drag\.tools\jdk21"; .\gradlew.bat :core:test --tests dev.dragclient.core.tools.CosmeticExportTest --console=plain --rerun-tasks`

```
> Configure project :platform:v1_21_4
Fabric Loom: 1.16.3

> Configure project :platform:v1_8_9
Fabric Loom: 1.16.3
Legacy Looming: 1.16.1

> Task :core:compileJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processResources
> Task :core:classes

> Task :core:compileTestJava
warning: [options] source value 8 is obsolete and will be removed in a future release
warning: [options] target value 8 is obsolete and will be removed in a future release
warning: [options] To suppress warnings about obsolete options, use -Xlint:-options.
3 warnings

> Task :core:processTestResources NO-SOURCE
> Task :core:testClasses
> Task :core:test

[Incubating] Problems report is available at: file:///D:/Python/Drag/build/reports/problems/problems-report.html

BUILD SUCCESSFUL in 16s
4 actionable tasks: 4 executed
```

Test XML: `<testsuite name="dev.dragclient.core.tools.CosmeticExportTest" tests="3" skipped="0" failures="0" errors="0" ... time="10.101">`

`$env:JAVA_HOME="D:\Python\Drag\.tools\jdk21"; .\gradlew.bat :core:build --console=plain`

```
> Configure project :platform:v1_21_4
Fabric Loom: 1.16.3

> Configure project :platform:v1_8_9
Fabric Loom: 1.16.3
Legacy Looming: 1.16.1

> Task :core:compileJava UP-TO-DATE
> Task :core:processResources UP-TO-DATE
> Task :core:classes UP-TO-DATE
> Task :core:jar
> Task :core:assemble
> Task :core:compileTestJava UP-TO-DATE
> Task :core:processTestResources NO-SOURCE
> Task :core:testClasses UP-TO-DATE
> Task :core:test
> Task :core:check
> Task :core:build

[Incubating] Problems report is available at: file:///D:/Python/Drag/build/reports/problems/problems-report.html

BUILD SUCCESSFUL in 18s
5 actionable tasks: 2 executed, 3 up-to-date
```

`.\gradlew.bat :core:exportCosmetics --console=plain` (first and second run both produced the same files and totals; the second run left `git status` with only the expected new cape/catalog files)

```
> Task :core:exportCosmetics
...
cape_founder                    24    101375
cape_media                      24     69662
cape_onair                      24     92095
cape_premiere                   24    171694
cape_owner                      24    147549
cape_gradient                   24    119124
catalog.json                     -     38715
TOTAL 5241034 bytes (budget 6291456 bytes)
Exported 86 file(s) to launcher-app\renderer\cosmetics

BUILD SUCCESSFUL in 3s
3 actionable tasks: 1 executed, 2 up-to-date
```

Cape rows from that export (`id frames bytes`): cape_autumn 24 44941, cape_gobbler 24 170009, cape_harvestmoon 24 42336, cape_aurora 24 355887, cape_logo 24 187304, cape_galaxy 24 231340, cape_inferno 24 200509, cape_ocean 24 294684, cape_rainbow 24 389451, cape_matrix 24 74988, cape_synthwave 24 26558, cape_void 24 290171, cape_sakura 24 24809, cape_storm 24 150097, cape_founder 24 101375, cape_media 24 69662, cape_onair 24 92095, cape_premiere 24 171694, cape_owner 24 147549, cape_gradient 24 119124. Face PNG total: 20 files, 263,034 bytes.

`.\gradlew.bat :core:exportCosmetics --args=--check --console=plain`

```
> Task :core:exportCosmetics
Cosmetics export matches committed files (86 file(s))

BUILD SUCCESSFUL in 4s
3 actionable tasks: 1 executed, 2 up-to-date
```

### Notes
- All generated files together (meshes, capes, catalog) are 5,241,034 bytes, under D2's 6 MB budget.
- `catalog.json` `cape.strip.width/height` are per-frame dimensions; the PNG height is `height * frames`.
- Nothing PENDING for S3.

### Status
DONE.
