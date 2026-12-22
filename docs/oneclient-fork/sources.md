# Upstream and Pinned Sources

## OneClient client fork

- Repository: `https://github.com/Polyfrost/OneClient`
- License: GPL-3.0 (`LICENSE.md` preserved in the fork)
- Pinned commit at audit time: `35ef679e3a0f799a5b86690e755be8725981510d`
  (2026-12-21, "feat!: replace the main menu with a bundle updater and manager (#5)")
- Build system: Gradle 9.9.0 wrapper, Stonecutter `0.9.7`, Kotlin `2.4.20`,
  Fabric Loom remap `1.19-SNAPSHOT`, Ploceus `1.17.4` for 1.8.9.
- Java toolchains: Java 25 for 1.8.9 Ornithe and 26.1+, Java 21 for earlier
  Fabric versions (per upstream `build.gradle.kts`).

### Target projects from OneClient's Stonecutter setup

| Project | Minecraft | Loader | Java |
| --- | --- | --- | --- |
| `1.8.9-ornithe` | 1.8.9 | Ornithe/Ploceus + Fabric Loader 0.20.1 + OSL | 25 |
| `1.21.1-fabric` | 1.21.1 | Fabric + Fabric API 0.116.15 | 21 |
| `1.21.11-fabric` | 1.21.11 | Fabric + Fabric API 0.141.6 | 21 |
| `26.1-fabric` | 26.1 / 26.1.1 / 26.1.2 | Fabric + Fabric API 0.155.2 | 25 |
| `26.2-fabric` | 26.2 | Fabric + Fabric API 0.157.0 | 25 |
| `26.3-fabric` | 26.3 | Fabric + Fabric API 0.166.2 | 25 |
| `26.4-fabric` | 26.4 / 26.4.1 | Fabric + Fabric API 0.169.2 | 25 |

## OneClient mod bundles

- Bundle manifest: `https://raw.githubusercontent.com/Polyfrost/DataStorageV2/main/data/oneclient/bundles/metadata.json`
- Bundle CDN base: `https://data-v2.polyfrost.org/oneclient/bundles/stable/`
- Bundle types per version: `hud`, `performance`, `qol`, `utility` (plus
  `skyblock` on 26.2/26.3).
- Bundle metadata versions at audit time:
  `1.8.9` (ornithe), `1.21.1`, `1.21.11`, `26.1.2`, `26.2`, `26.3`, `26.4.1`.
- 1.8.9 bundles depend on Fabric Loader `0.20.1`, Minecraft `1.8.9`, and ship
  `ornithe-standard-libraries-0.22.2.jar` plus `fabric-language-kotlin`.
- Performance 1.8.9 bundle includes (audit snapshot): OneConfig, Polydium,
  Sarcio, WindowsPriorityBoost, Argentum, Argentum Extras, asynclogger, Cera,
  dynamic-fps, exploint, fabric-language-kotlin, gla, OSL, PolyCompose,
  PolyPlus, pylon, sciophobia, slipstream, soundfix, starlight.
- HUD 1.8.9 bundle includes EvergreenHUD and VanillaHUD; these are candidates
  to exclude/disable because DragClient owns the HUD renderer.

Exact hashes are recorded in `launcher-app/data/bundles.json` (created in
Phase 3/4) once pinned for the launcher.

## DragClient legacy code retired by this plan

- `platform/v1_8_9/` (Legacy Fabric/Java 8) — removed.
- `platform/v1_21_4/` (standalone 1.21.4 platform) — removed.
- `core/.../modules/` — gameplay modules not ported; OneClient bundles replace
  them.
- `launcher-app/data/external-mods.json` Legacy Fabric optional mods —
  replaced/removed from active catalogue.
