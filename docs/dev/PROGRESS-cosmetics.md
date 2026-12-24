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

## S4 - Launcher catalog

### Changes
- `launcher-app/launcher-core/src/cosmetics.rs`:
  - Embeds `launcher-app/renderer/cosmetics/catalog.json` with `include_str!("../../renderer/cosmetics/catalog.json")`, parses it once into a `OnceLock<Value>`, and validates `version == 1` plus non-empty items with `id` and `type`.
  - `list(paths)` returns every catalog item unchanged (including all metadata and file paths/hashes) with an added `equipped` boolean computed from `/loadout/equipped/<type>`.
  - `equip(paths, id, equipped)` looks the item up in the embedded catalog, uses its `type` (`CAPE`, `WINGS`, `HAT`, `HALO`, `BANDANA`, `AURA`) as the slot, and only inserts/removes that one entry in `/loadout/equipped`. All other keys in `cosmetics.json` (`colors`, `chroma`, other loadout keys, unknown top-level/slot keys) are left untouched; writes stay atomic.
- `launcher-app/renderer/mock-api.js`: removed the hardcoded 5-item mock list; the browser preview fetches `cosmetics/catalog.json` (the same generated catalog), returns async `list()`, and `equip(id, equipped)` enforces one item per slot and returns the updated catalog items.
- Updated `cosmetics_catalog_list_and_equip_preserve_loadout` in `launcher-app/launcher-core/tests/core_tests.rs`: checks 44 items from the embedded catalog, cape asset metadata, one-per-slot replacement, and preservation of `colors`, `chroma`, unknown loadout keys, `showOwn` and unknown top-level keys.

### Checks

`$env:PATH="$env:USERPROFILE\.cargo\bin;$env:PATH"; cargo test --manifest-path launcher-app/launcher-core/Cargo.toml`

```
   Compiling launcher-core v2.26.2 (D:\Python\Drag\launcher-app\launcher-core)
warning: unused import: `UNKNOWN`
 --> src\java.rs:6:58
  |
6 | use crate::errors::{CoreError, CoreResult, JAVA_MISSING, UNKNOWN};
  |                                                          ^^^^^^^
  |
  = note: `#[warn(unused_imports)]` (part of `#[warn(unused)]` on by default)

warning: value assigned to `start` is never read
   --> src\http.rs:337:13
    |
337 |             start = 0;
    |             ^^^^^
    |
    = help: maybe it is overwritten before being read?
    = note: `#[warn(unused_assignments)]` (part of `#[warn(unused)]` on by default)

warning: `launcher-core` (lib) generated 2 warnings (1 duplicate) (run `cargo fix --lib -p launcher-core` to apply 1 suggestion)
warning: variable does not need to be mutable
   --> tests\core_tests.rs:154:9
    |
154 |     let mut plain = AccountStore::load(&paths, None);
    |         ----^^^^^
    |         |
    = help: remove this `mut`
    = note: `#[warn(unused_mut)]` (part of `#[warn(unused)]` on by default)

warning: `launcher-core` (lib test) generated 2 warnings (1 duplicate)
warning: `launcher-core` (test "core_tests") generated 1 warning (run `cargo fix --test "core_tests" -p launcher-core` to apply 1 suggestion)
    Finished `test` profile [unoptimized + debuginfo] target(s) in 29.13s
     Running unittests src\lib.rs (D:\Python\Drag\launcher-app\launcher-core\target\debug\build\launcher-core\a04ac551822dcdad\out\launcher_core-a04ac551822dcdad.exe)

running 0 tests

test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s

     Running tests\core_tests.rs (D:\Python\Drag\launcher-app\launcher-core\target\debug\build\launcher-core\f9a7aa9b67f38c1d\out\core_tests-f9a7aa9b67f38c1d.exe)

running 14 tests
test fabric_loader_version_rules ... ok
test auth_messages_and_constants ... ok
test releases_versions_compare ... ok
test value_to_strings_reads_arrays ... ok
test util_helpers ... ok
test releases_assets_and_checksums ... ok
test launch_command_substitutes_variables_and_redacts ... ok
test external_mods_catalog_list_and_download_url ... ok
test accounts_migrate_msa_type_and_recover_selection ... ok
test zip_extracts_and_blocks_zip_slip ... ok
test launch_rules_and_event_format ... ok
test accounts_offline_and_microsoft_round_trip ... ok
test mods_list_toggle_and_profile_repair ... ok
test cosmetics_catalog_list_and_equip_preserve_loadout ... ok

test result: ok. 14 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.04s

   Doc-tests launcher_core

running 0 tests

test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
```

`node --check launcher-app/renderer/mock-api.js` and a catalog sanity read:

```
catalog version 1 items 44 first cape_autumn last aura_orbit
```

### Notes
- The warnings shown are pre-existing in `java.rs`, `http.rs` and the old `accounts` test, not from the cosmetics work.
- Nothing PENDING for S4.

### Status
DONE.

## S5 - Player skin in the preview

### Changes
- `launcher-app/launcher-core/src/accounts.rs`: Microsoft accounts now record the active skin URL and variant (`skinUrl`, `skinVariant`) from the Minecraft profile. `PublicAccount` exposes those two optional fields (never tokens), and `AccountStore::set_skin` updates them atomically while preserving all other fields.
- `launcher-app/launcher-core/src/auth.rs`: after reading `/minecraft/profile`, the active entry from the `skins` array is stored with its URL and `SLIM`/`CLASSIC` variant.
- Added `launcher-app/launcher-core/src/skin.rs`:
  - `validate_skin_url`: only HTTPS URLs on `textures.minecraft.net`, no credentials, ports, fragments or empty path. `normalize_profile_url` upgrades the exact legacy `http://textures.minecraft.net/...` profile URL form to HTTPS before validating; all other HTTP/non-Mojang hosts are rejected.
  - `validate_png`: checks the PNG signature, every chunk CRC, IHDR (first chunk, 13 bytes), 8-bit RGBA, non-interlaced/Adam7, 64 x 32 or 64 x 64 dimensions, `IEND`, and a 512 KiB size cap.
  - `profile_skin`: extracts the ACTIVE skin (fallback: first valid skin) as `(https url, slim|classic)`.
  - Cache in `%APPDATA%\.dragclient\skin-cache\<sha256(url)>.png` (new `Paths::skin_cache`), validated on every read; downloads via the shared HTTP client with a 20 s timeout, 2 attempts and a `textures.minecraft.net` URL; cached atomically. `skin_for` returns `{ available, accountId, name, uuid, url, variant, width, height, dataUrl }` with the PNG as a data URL.
  - `account_skin`: offline accounts return `None` without any network or cache access; Microsoft accounts use their stored skin URL or fetch `/minecraft/profile` with their decrypted token if none is stored, then return the cached/downloaded payload.
- `launcher-app/launcher-core/src/lib.rs` exports `skin`; `paths.rs` adds `skin_cache()`.
- `launcher-app/src-tauri/src/lib.rs`: settings gain `showMySkin` (default `true`, `clean_settings` reads it); new async command `drag_account_skin` returns `null` when the setting is off or no skin is available, logs and returns `null` on failure so the preview falls back to the neutral figure; command registered in `generate_handler!`.
- `launcher-app/renderer/api.js` exposes `window.drag.cosmetics.skin()` mapped to `drag_account_skin`; `mock-api.js` returns `null` and has `showMySkin: true`.
- `launcher-app/renderer/index.html` adds the Settings toggle "Show my skin in previews" (`#showSkin`, default on); `app.js` applies/saves `showMySkin`.
- `PRIVACY.md` documents the local skin cache and that the own skin is downloaded from `textures.minecraft.net` only for preview when the setting is on, with the off switch using the neutral skin without downloading.
- Tests in `launcher-app/launcher-core/tests/core_tests.rs`: URL/profile/Png validation, base64, updated Microsoft profile round trip, and offline accounts making no network/cache calls.

### Checks

`$env:PATH="$env:USERPROFILE\.cargo\bin;$env:PATH"; cargo test --manifest-path launcher-app/launcher-core/Cargo.toml`

```
   Compiling launcher-core v2.26.2 (D:\Python\Drag\launcher-app\launcher-core)
warning: unused import: `UNKNOWN`
 --> src\java.rs:6:58
  |
6 | use crate::errors::{CoreError, CoreResult, JAVA_MISSING, UNKNOWN};
  |                                                          ^^^^^^^
  |
  = note: `#[warn(unused_imports)]` (part of `#[warn(unused)]`) on by default

warning: value assigned to `start` is never read
   --> src\http.rs:337:13
    |
337 |             start = 0;
    |             ^^^^^^^^^
    |
    = help: maybe it is overwritten before being read?
    |
    = note: `#[warn(unused_assignments)]` (part of `#[warn(unused)]`) on by default

warning: `launcher-core` (lib) generated 2 warnings (2 duplicates)
warning: variable does not need to be mutable
   --> tests\core_tests.rs:159:9
    |
159 |     let mut plain = AccountStore::load(&paths, None);
    |         ----^^^^^
    |         |
    |         help: remove this `mut`
    |
    = note: `#[warn(unused_mut)]` (part of `#[warn(unused)]`) on by default

warning: `launcher-core` (lib test) generated 2 warnings (run `cargo fix --lib -p launcher-core --tests` to apply 1 suggestion)
warning: `launcher-core` (test "core_tests") generated 1 warning (run `cargo fix --test "core_tests" -p launcher-core` to apply 1 suggestion)
    Finished `test` profile [unoptimized + debuginfo] target(s) in 21.11s
     Running unittests src\lib.rs (D:\Python\Drag\launcher-app\launcher-core\target\debug\build\launcher-core\a04ac551822dcdad\out\launcher_core-a04ac551822dcdad.exe)

running 0 tests

test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s

     Running tests\core_tests.rs (D:\Python\Drag\launcher-app\launcher-core\target\debug\build\launcher-core\f9a7aa9b67f38c1d\out\core_tests-f9a7aa9b67f38c1d.exe)

running 16 tests
test auth_messages_and_constants ... ok
test fabric_loader_version_rules ... ok
test releases_versions_compare ... ok
test value_to_strings_reads_string_arrays ... ok
test util_helpers ... ok
test skin_url_profile_validation_and_png_checks ... ok
test releases_assets_and_checksums ... ok
test launch_command_substitutes_variables_and_redacts ... ok
test launch_rules_and_event_format ... ok
test skin_offline_account_has_no_remote_skin ... ok
test accounts_migrate_msa_type_and_recover_selection ... ok
test external_mods_catalog_list_and_download_url ... ok
test zip_extracts_and_blocks_zip_slip ... ok
test cosmetics_catalog_list_and_equip_preserve_loadout ... ok
test mods_list_toggle_and_profile_repair ... ok
test accounts_offline_and_microsoft_round_trip ... ok

test result: ok. 16 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.03s

   Doc-tests launcher_core

running 0 tests

test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
```

`node --check launcher-app/renderer/app.js; node --check launcher-app/renderer/mock-api.js; node --check launcher-app/renderer/api.js`

```
(no output, exit code 0)
```

`$env:PATH="$env:USERPROFILE\.cargo\bin;$env:PATH"; cargo check --manifest-path launcher-app/src-tauri/Cargo.toml`

```
    Locking 1 package to highest compatible version
    Updating launcher-core v2.26.1 (D:\Python\Drag\launcher-app\launcher-core) -> v2.26.2
   Compiling drag-client-launcher v2.26.2 (D:\Python\Drag\launcher-app\src-tauri)
    Checking launcher-core v2.26.2 (D:\Python\Drag\launcher-app\launcher-core)
warning: unused import: `UNKNOWN`
 --> D:\Python\Drag\launcher-app\launcher-core\src\java.rs:6:58
  |
6 | use crate::errors::{CoreError, CoreResult, JAVA_MISSING, UNKNOWN};
  |                                                          ^^^^^^^
  |
  = note: `#[warn(unused_imports)]` (part of `#[warn(unused)]`) on by default

warning: value assigned to `start` is never read
   --> D:\Python\Drag\launcher-app\launcher-core\src\http.rs:337:13
    |
337 |             start = 0;
    |             ^^^^^^^^^
    |
    = help: maybe it is overwritten before being read?
    |
    = note: `#[warn(unused_assignments)]` (part of `#[warn(unused)]`) on by default

warning: `launcher-core` (lib) generated 2 warnings (run `cargo fix --lib -p launcher-core` to apply 1 suggestion)
    Finished `dev` profile [unoptimized + debuginfo] target(s) in 1m 01s
```

### Notes
- The two Cargo lock files only updated the already-bumped package versions from `2.26.1` to `2.26.2` (matching the committed `Cargo.toml` files) when Cargo ran.
- The player skin is fetched by the backend only; the renderer CSP still allows no remote connections.
- Nothing PENDING for S5.

### Status
DONE.

## S6 - Real 3D preview rewrite

### What changed
- Added `launcher-app/renderer/cosmetic-format.js`: a pure DCM1/DCA1 decoder (gzip through `DecompressionStream`, little-endian header/frame parsing, coordinate/flag/truncation validation) and a JS-generated 64x64 neutral fallback skin. No DOM or WebGL code in this module.
- Rewrote `launcher-app/renderer/figure3d.js` as a real WebGL renderer:
  - Ported `PlayerFigure.java` geometry: body/head/limbs (`skinBox` + outer layers, slim arms, classic 64x64 and legacy 64x32 UVs), idle arm sway, and the vanilla-layout cape with animated 88x68 frame crop UVs.
  - Loads generated meshes/animations from `cosmetics/meshes/` and cape strips from `cosmetics/capes/` through the catalog, caches decoded data + cape bitmaps, plays loop and pingpong animations at the exported fps, and only uses exported default ARGB colours (D3; `setAccent` is a compatibility no-op).
  - D5 lighting: emissive quads are unlit; other quads use two directional lights with normals computed in JS (exported quad normals plus skin/cape face normals). Quads with alpha < 255 (including skin/cape outer layers) are drawn after opaque geometry, sorted back-to-front, with depth writes disabled.
  - Shows the player's own skin through `window.drag.cosmetics.skin()` when settings `showMySkin` is enabled, and falls back to the generated neutral 64x64 skin for offline/signed-out/error/no-skin states. No Mojang textures are bundled.
  - Drag-to-rotate, reduce-motion handling, `renderThumbnail(canvas, item, options)` for the catalog, and the existing figure API (`setWorn`, `setAccent`, `setReduceMotion`, `setActive`, `dispose`).
- `launcher-app/renderer/index.html` loads `cosmetic-format.js` before `figure3d.js`.
- `launcher-app/renderer/app.js` pushes `showMySkin` changes into the figure and refreshes the skin when the active account changes.
- Added `launcher-app/tools/cosmetics.test.js` Node tests covering catalog shape, every generated sha256/dimension, decoding every mesh/animation, malformed-input rejection, the neutral skin, animation frame selection and lighting.

### Checks
`node --check launcher-app/renderer/cosmetic-format.js; node --check launcher-app/renderer/figure3d.js; node --check launcher-app/renderer/app.js; node --test launcher-app/tools/cosmetics.test.js` (after fixing a frame-size validation bug caught by the malformed-input test):

```text
✔ catalog has the full 44-item set with the expected group mapping (1.6231ms)
✔ every generated file reference matches its sha256 and dimensions (24.789ms)
✔ all mesh and animation files decode and stay inside the DCM1/DCA1 contract (271.5657ms)
✔ decoder rejects malformed DCM1/DCA1 input (1.8859ms)
✔ neutral fallback skin is a generated 64x64 RGBA texture (1.1199ms)
✔ animation frame sampling honours loop and pingpong (0.2879ms)
✔ lighting helper is unlit for emissive quads and two-light shaded otherwise (0.1984ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 419.8245
```

### Notes
- The pure decoder's initially untested truncation check used 8 bytes per vertex instead of 10; the malformed-input test exposed it and it is fixed in the committed version.
- The renderer API remains compatible with the current `app.js` wiring; the real catalog tiles/tabs/thumbnails are S7.
- In-engine visual verification/screenshot still needs a Windows/WebView2 run; the Node tests verify the binary contract and sampling logic but cannot exercise a GPU context here.

### Status
DONE (screenshot has not been taken yet; Windows/WebView2 visual check remains for S7).

## S7 - Real catalog UI, tabs and lazy thumbnails

### What changed
- `launcher-app/renderer/index.html`: cosmetics tabs are now All, Capes, Wings, Head, Auras (D6), with data filters `all`, `capes`, `wings`, `head`, `auras`.
- `launcher-app/renderer/app.js`:
  - Removed the fake SVG `COSMETIC_ART` catalog.
  - `renderCosmetics()` builds one tile per catalog item (all 44). Tiles are grouped using the catalog `group` field (`capes`, `wings`, `head`, `auras`); filtering uses that group so Head includes HAT, HALO and BANDANA.
  - Each tile shows the generated rarity chip (`rarityName` in `rarityColor`) and, for seasonal items, the season name chip (`season.name` in `season.color` with the season window in the title). No locked states are shown.
  - Previews are lazy through an `IntersectionObserver` rooted on the scrollable tile grid. Capes use their generated `<id>.face.png`; mesh items get real 3D mannequin thumbnails from `CosmeticFigure.renderThumbnail(canvas, item, { width: 128, height: 128 })` through a sequential queue so only one extra WebGL context is active at a time.
  - Unhiding a tab re-observes pending tiles so thumbnails load when a filter becomes visible.
- `launcher-app/renderer/styles.css`: tile preview/chip layout and `minmax(0, 1fr)` grid constraints so long names truncate cleanly and the 320px preview stage stays in its column. Look outside the cosmetics view is unchanged.
- `launcher-app/renderer/figure3d.js`: `renderThumbnail` passes `neutralOnly: true` so catalog thumbnails always use the neutral mannequin (matching `CosmeticsScreen.drawModelThumb`), never the player's own skin.
- `docs/screenshots/launcher-cosmetics.png`: refreshed with a real renderer screenshot showing the full 44-item catalog, chips, real generated previews and the 3D stage with equipped cape, wings, crown and aura.

### Checks
`node --check launcher-app/renderer/app.js; node --test launcher-app/tools/cosmetics.test.js`

```text
✔ catalog has the full 44-item set with the expected group mapping (1.3184ms)
✔ every generated file reference matches its sha256 and dimensions (30.0561ms)
✔ all mesh and animation files decode and stay inside the DCM1/DCA1 contract (282.8033ms)
✔ decoder rejects malformed DCM1/DCA1 input (1.5521ms)
✔ neutral fallback skin is a generated 64x64 RGBA texture (1.1861ms)
✔ animation frame sampling honours loop and pingpong (0.3654ms)
✔ lighting helper is unlit for emissive quads and two-light shaded otherwise (0.191ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 445.1051
```

Browser screenshot run (local static server + headless Chrome 1120x700, SwiftShader WebGL, mock API, clicked Cosmetics then equipped `cape_aurora`, `wings_angel`, `hat_crown`, `aura_leaves`):

```json
{
  "eq": [true, true, true, true],
  "diag": {
    "viewOn": true,
    "tabs": ["All", "Capes", "Wings", "Head", "Auras"],
    "asideRect": [759, 81, 320, 578],
    "tileWidths": [215, 215, 215],
    "tiles": 44,
    "equipped": 4,
    "equippedNames": ["Falling Leaves", "Aurora Borealis", "Angel Wings", "Royal Crown"],
    "visibleTiles": 44,
    "canvases": 24,
    "imgs": 9,
    "chips": 50,
    "seasons": 6,
    "glCanvas": [220, 280],
    "figDisplay": "block",
    "dollHidden": true
  },
  "errors": []
}
```

The screenshot at `docs/screenshots/launcher-cosmetics.png` shows the neutral generated skin mannequin wearing the equipped items, the 3D preview stage inside its 320px column, lazy cape face images and rendered mesh thumbnails, rarity/season chips, and the Worn badges.

### Notes
- The first screenshot run caught a layout bug: `white-space: nowrap` made the tile grid overflow its column and pushed the preview aside off-screen. Fixed with `minmax(0, 1fr)` tracks, `min-width: 0` and a narrower text column beside the preview, then re-verified with the screenshot above.
- The visual check ran in Chrome with mock data (WebGL via SwiftShader). A final pass inside the packaged Tauri/WebView2 app with a signed-in Microsoft skin is still recommended but no longer blocks the UI work.

### Status
DONE.

## S8 - Documentation, CI checks and final report

### What changed
- `docs/cosmetics.md`: documented that the Java catalogue/exporter is the single source of truth, the committed generated files under `launcher-app/renderer/cosmetics/` (mesh/animation binary layout, cape strip/face, catalog hashes, 44 items = 20 capes + 24 meshes, 86 files under 6 MB), the launcher tabs/tiles/thumbnails/3D stage, default-colour-only previews, D5 lighting/alpha ordering, own-skin setting + generated neutral fallback, loadout preservation, and regeneration/check commands.
- `launcher-app/README.md`: added the cosmetic preview files/modules/tests to the layout, the `node --test tools/cosmetics.test.js` command, exporter commands, and `skin-cache\`.
- `README.md`: described the real 44-item catalog, tabs, chips, 3D preview, skin setting and generated preview pipeline; added exporter/check/test commands to Build from source.
- `CHANGELOG.md`: added an `Unreleased` section covering the real cosmetics preview, exporter/CI checks, own-skin preview toggle and catalog/loadout preservation.
- `docs/smoke-test.md`: added a manual cosmetics checklist item (tabs, chips, lazy thumbnails, drag rotation, own skin toggle vs neutral fallback).
- `.github/workflows/ci.yml` and `.github/workflows/release.yml`: added `node --test launcher-app/tools/cosmetics.test.js`; release now also runs `./gradlew :core:exportCosmetics --args=--check`.
- Refreshed `docs/screenshots/launcher-cosmetics.png` in S7.

### Final checks
`$env:JAVA_HOME="D:\Python\Drag\.tools\jdk21"; .\gradlew.bat :core:exportCosmetics --args=--check --console=plain`

```text
> Task :core:exportCosmetics
Cosmetics export matches committed files (86 file(s))

BUILD SUCCESSFUL in 11s
3 actionable tasks: 1 executed, 2 up-to-date
```

`node --check launcher-app\renderer\cosmetic-format.js; node --check launcher-app\renderer\figure3d.js; node --check launcher-app\renderer\app.js; node --check launcher-app\renderer\mock-api.js; node --check launcher-app\renderer\api.js; node --test launcher-app\tools\cosmetics.test.js`

```text
✔ catalog has the full 44-item set with the expected group mapping (1.9782ms)
✔ every generated file reference matches its sha256 and dimensions (31.9537ms)
✔ all mesh and animation files decode and stay inside the DCM1/DCA1 contract (331.2825ms)
✔ decoder rejects malformed DCM1/DCA1 input (1.7152ms)
✔ neutral fallback skin is a generated 64x64 RGBA texture (1.2334ms)
✔ animation frame sampling honours loop and pingpong (0.2902ms)
✔ lighting helper is unlit for emissive quads and two-light shaded otherwise (0.3252ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 501.923
```

`cargo test --manifest-path launcher-app/launcher-core/Cargo.toml`

```text
running 16 tests
test auth_messages_and_constants ... ok
test fabric_loader_version_rules ... ok
test util_helpers ... ok
test external_mods_catalog_list_and_download_url ... ok
test releases_versions_compare ... ok
test value_to_strings_reads_string_arrays ... ok
test accounts_migrate_msa_type_and_recover_selection ... ok
test cosmetics_catalog_list_and_equip_preserve_loadout ... ok
test mods_list_toggle_and_profile_repair ... ok
test releases_assets_and_checksums ... ok
test accounts_offline_and_microsoft_round_trip ... ok
test launch_rules_and_event_format ... ok
test launch_command_substitutes_variables_and_redacts ... ok
test skin_url_profile_validation_and_png_checks ... ok
test zip_extracts_and_blocks_zip_slip ... ok
test skin_offline_account_has_no_remote_skin ... ok

test result: ok. 16 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.84s
```

The Cargo warnings shown are the pre-existing `java.rs` unused `UNKNOWN`, `http.rs` `start` assignment and old `accounts` test `mut plain`; none are from cosmetics code.

### Remaining manual check
`PENDING - needs Windows run`: a visual pass inside the packaged Tauri/WebView2 launcher with a signed-in Microsoft account to confirm the real account skin loads through the backend cache and that **Settings -> Show my skin in previews** switches between the real skin and the neutral generated skin. The renderer was verified in headless Chrome with the mock API and WebGL (SwiftShader); exact steps:
1. `cd launcher-app`, `npm install`, `npm run dev`.
2. Sign in with a Microsoft account, open Cosmetics, confirm the 3D stage shows that account's skin.
3. Turn off Settings -> Show my skin in previews; reopen Cosmetics and confirm the neutral generated skin appears with no `textures.minecraft.net` request in devtools/network logs.

### Final summary
All steps S1-S8 are complete and committed locally on `feat/launcher-real-cosmetics` (not pushed):
- `1c06be5` S1 exporter skeleton and recording renderer
- `312b732` S2 export cosmetic meshes and animations
- `e410fde` S3 export capes and catalog
- `7fa6024` S4 full launcher catalog
- `1897892` S5 player skin preview backend
- `09a2391` S6 real 3D preview figure
- `906d52f` S7 real catalog UI and thumbnails
- S8 docs/CI/final report (this commit)

Unrelated untracked files (`knownbugs.md`, `drag_icon.png`, `drag_logo.png`, `package.json`, `package-lock.json`) were left untouched. `skills-lock.json` was not touched.

### Status
DONE (one optional Windows/WebView2 manual visual check marked PENDING above).

## Follow-up - category tabs visible and larger preview figure

### What changed
- `launcher-app/renderer/styles.css`: `.cos .sub-tabs{flex:0 0 auto}` stops the Cosmetics tab strip shrinking inside the flex column (it had collapsed to 6.9px because both the tab strip and the huge tile grid could shrink). The Cosmetics preview column is now `clamp(340px, 38vw, 440px)` and the 3D canvas fills it (`width:100%`, height up to 430px). This only affects the Cosmetics view.
- `launcher-app/renderer/figure3d.js`: tightened the stage camera fit and horizontal spans (body 20, aura 34, wings 58) so the person fills the larger preview.
- `docs/screenshots/launcher-cosmetics.png`: refreshed with category tabs visible and the larger figure.

### Checks
`node --check launcher-app/renderer/figure3d.js; node --test launcher-app/tools/cosmetics.test.js`

```text
✔ catalog has the full 44-item set with the expected group mapping (2.3376ms)
✔ every generated file reference matches its sha256 and dimensions (28.7034ms)
✔ all mesh and animation files decode and stay inside the DCM1/DCA1 contract (423.0054ms)
✔ decoder rejects malformed DCM1/DCA1 input (2.6303ms)
✔ neutral fallback skin is a generated 64x64 RGBA texture (1.2832ms)
✔ animation frame sampling honours loop and pingpong (0.3307ms)
✔ lighting helper is unlit for emissive quads and two-light shaded otherwise (0.247ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 573.0569
```

Headless Chrome category check after the fix (`All`/`Capes`/`Wings`/`Head`/`Auras` visible tiles: 44/20/5/13/6) and screenshot run:

```json
{
  "ctRect": [41, 143, 678, 38],
  "tabs": [
    ["All", 44, ["capes", "capes", "capes"]],
    ["Capes", 20, ["capes", "capes", "capes"]],
    ["Wings", 5, ["wings", "wings", "wings"]],
    ["Head", 13, ["head", "head", "head"]],
    ["Auras", 6, ["auras", "auras", "auras"]]
  ],
  "asideRect": [653, 81, 426, 578],
  "tileWidths": [183, 183, 183],
  "tiles": 44,
  "equipped": 4,
  "glCanvas": [376, 430],
  "errors": []
}
```

### Status
DONE.
