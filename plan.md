# Plan: OneClient fork with DragClient UI

## Goal

Replace our single-version module client with a fork of OneClient that builds for
all of OneClient's supported Minecraft versions, while keeping our Rust launcher
(`launcher-app/`) and our showcase presentation layer (main menu, HUD, themes,
cosmetics).

- **1.8.9:** Ornithe only. No Legacy Fabric anywhere.
- **Modern versions:** Fabric only.
- **Modules/features/performance:** replaced by OneClient's mod bundles. We do
  not port our 97 gameplay modules.
- **UI, HUD, themes, cosmetics:** ours.

## Version matrix

| Minecraft | Loader |
| --- | --- |
| 1.8.9 | Ornithe (Fabric Loader profile + Ornithe standard libraries) |
| 1.21.1 | Fabric |
| 1.21.11 | Fabric |
| 26.1–26.4 | Fabric |

- Drop our separate `platform/v1_8_9` (Legacy Fabric) build completely.
- Drop our separate `platform/v1_21_4` build; use the OneClient version matrix.
- Add future versions through the shared multi-version build, not by cloning the
  whole client.

## What we keep vs replace

### Keep from DragClient

- Rust launcher in `launcher-app/` (`launcher-core` + `src-tauri` Tauri 2) and
  its current UI.
- Showcase main menu and menu background.
- In-game HUD, HUD editor and HUD layout/config.
- Themes, fonts, widgets, icon set, rendering helpers.
- Cosmetics and cosmetic rendering.
- Our motion blur effect, exposed as a selectable option in the new motion
  blur module (alongside OneClient/PolyBlur, never both rendering at once).
- Local UI/cosmetic config and profiles.

### Take from OneClient

- Multi-version client build (Stonecutter: 1.8.9 Ornithe + Fabric modern).
- Version/loader adapters and bundle handling.
- OneClient mod bundles (Performance, QoL, Utility, HUD mods as needed) for
  gameplay modules, QoL and performance.
- Ornithe 1.8.9 stack and the same 1.8.9 performance mods OneClient uses.

### Drop from DragClient

- Legacy Fabric toolchain, platform and optional mods.
- Our 97 module implementations and their version-specific hooks.
- OneClient's duplicate visual layers: PolyPlus/Polyfrost main menu, cosmetic
  visuals and standalone HUD rendering mods are disabled/excluded where they
  conflict with our UI.
- Our old `platform/v1_8_9` and `platform/v1_21_4` jars once the fork replaces
  them.

## Architecture

### Client jar

Fork OneClient's multi-version build and compile a DragClient UI/cosmetics layer
into the jar for every supported version.

Extract only the presentation/cosmetic parts of `core/`:

- `gui/` — menu, widgets, HUD editor, theme/settings screens
- `hud/` — HUD elements/manager/layout, adapted so it no longer depends on
  dropped gameplay modules
- `render/`, `font/`, `json/`, `config/` — renderer, fonts, themes, local
  storage; remove module-list assumptions
- `cosmetic/` — cosmetics and catalog/rendering

Do not port `core/modules/` or version-specific gameplay modules. OneClient's
mods provide those features. Where a DragClient HUD element needs data that
used to come from our module (for example FPS or keystrokes), keep that HUD
element self-contained or integrate with the OneClient mod's data; otherwise
use OneClient's bundle.

Our HUD is authoritative. Do not run a second HUD renderer from OneClient's
HUD bundle at the same time. Exclude/disable conflicting HUD mods (for example
EvergreenHUD/VanillaHUD) unless a specific one is needed for data and can run
without drawing its own HUD.

Our cosmetics are authoritative. Disable PolyPlus/OneClient cosmetic rendering
that overlaps ours.

OneClient's motion blur module (PolyBlur) gets a selectable mode/option for
**DragClient motion blur**. Port our motion blur (frame-blend math + post
effect, including the 1.8.9 LWJGL2 implementation) into the fork, surface the
choice in the motion blur module settings, and make the modes mutually
exclusive so they never both render on the same frame.

Bundle/mod configuration stays reachable from our menu, using OneClient's
bundle logic; any OneConfig settings screen opens from our UI instead of
replacing our main menu/HUD.

### Rust launcher (`launcher-app/`)

Keep the existing Tauri 2 shell and renderer. Generalize the Rust backend:

- Replace hardcoded `VERSION = "1.8.9"` with a version manifest listing
  Minecraft version, loader (Ornithe or Fabric), loader version, Java
  requirement, DragClient jar and OneClient bundle set.
- Replace the Legacy Fabric installer in `launcher-core/src/fabric.rs`
  (`meta.legacyfabric.net`) with:
  - Ornithe 1.8.9 profiles (match the OneClient toolchain; currently around
    Fabric Loader 0.20.1 + Ornithe standard libraries — pin and verify).
  - Fabric 1.21.1 / 1.21.11 / 26.x profiles for modern versions.
- Stop forcing `jre-legacy` / Java 8 for 1.8.9 in `java.rs`. Provision and use
  the per-version Java runtime required by the pinned OneClient stack (the
  current OneClient 1.8.9 Ornithe stack documents Java 25; verify against the
  pinned manifest).
- Make `paths.rs`, `mods.rs` and instance folders version-aware:
  `instances/<mc-version>`, matching jar names and mod folders.
- Install verified OneClient bundle files plus our DragClient UI/cosmetics jar.
- Remove Legacy Fabric-only optional mods (`Ksyxis`, `Phosphor-Legacy`,
  `OptiFabric`, OptiFine as currently wired) from the launcher catalogue;
  replace with bundle-based optional mods where appropriate.
- Keep the launcher UI and UX unchanged apart from version/bundle controls.

### Bundle input

Pin OneClient's bundle metadata (Performance, QoL, Utility and selected HUD
mods). Store a pinned/verified manifest in the launcher data. Filter out mods
that provide duplicate main menu, HUD rendering or cosmetics. Record each
mod's version, hash and source so updates are deliberate.

## Implementation phases

### Phase 1 — Fork and build

- Create a working branch for the OneClient fork.
- Bring in OneClient's multi-version Gradle/Stonecutter setup for 1.8.9
  Ornithe and modern Fabric.
- Remove our Legacy Fabric target and `legacy-looming`.
- Build a clean 1.8.9 Ornithe jar and one modern Fabric jar first.
- Verify all target versions compile before adding our UI.

### Phase 2 — Extract and port DragClient UI/cosmetics

- Copy only `gui/`, `hud/`, `render/`, `font/`, `cosmetic/` and supporting
  config/render utilities from `core/`.
- Remove all gameplay-module references; keep HUD elements self-contained or
  backed by OneClient data.
- Adapt version-specific screen/input/render calls through per-version
  adapters.
- Keep our showcase main menu, HUD editor, themes and cosmetics as the visible
  presentation layer.
- Port our motion blur math and post-processing renderer (including the 1.8.9
  implementation) into the fork. Add a selectable motion blur mode to the
  motion blur module (OneClient/PolyBlur vs DragClient, plus existing off
  behavior if present), with the modes mutually exclusive.
- Make sure our jar does not enable duplicate OneClient visual HUD/cosmetics.

### Phase 3 — Generalize launcher

- Add the version manifest and version picker in `launcher-app`.
- Implement Ornithe 1.8.9 and Fabric modern loader installation.
- Implement per-version Java runtime resolution/download.
- Make jars, mod folders and instances version-specific.
- Add bundle installation/verification and hide/disable conflicting HUD/menu/
  cosmetics mods.
- Remove all Legacy Fabric code paths, metadata URLs and legacy optional mods.
- Update launcher labels/text that currently assume 1.8.9 + Legacy Fabric.

### Phase 4 — Integrate OneClient mods

- Install the pinned OneClient bundle set for each version.
- Wire our menu to toggle/open OneClient mods and their settings.
- Confirm our HUD and cosmetics remain in front of/supersede OneClient defaults.
- Wire the motion blur module's mode option so DragClient motion blur and
  OneClient/PolyBlur motion blur are mutually exclusive and both can be
  selected from the module's settings.
- Test launching 1.8.9 Ornithe and each modern Fabric version from the Rust
  launcher.

### Phase 5 — 1.8.9 benchmark

Benchmark on the same machine with identical Java, JVM args, render distance,
resolution, settings and fixed worlds:

1. Vanilla 1.8.9 on Ornithe
2. Ornithe + OneClient 1.8.9 bundle
3. Ornithe + OneClient 1.8.9 bundle + DragClient UI/cosmetics jar

Metrics: average FPS, 1% low, p99 frame time, stutter count, memory, startup
time. Use Spark for profiling and a repeatable fixed-scene benchmark run.
Target: DragClient UI/cosmetics adds no meaningful overhead versus the
OneClient bundle run (investigate any consistent regression beyond a few
percent), and Ornithe + the same bundle matches OneClient's performance.

### Phase 6 — Roll out and clean up

- Add the remaining modern versions to the launcher manifest.
- Remove old Legacy Fabric and single-version client code once parity is
  proven.
- Update README/PROGRESS/notes for the new architecture.
- Keep GPL-3.0 licensing and attribution for OneClient/forked code and bundled
  mods; use DragClient branding and do not reuse Polyfrost logos/assets.

## Constraints and decisions

- Rust launcher stays in `launcher-app/`; no return to Electron and no fork of
  OneLauncher.
- No Legacy Fabric for 1.8.9; Ornithe only.
- Fabric for all modern versions.
- Our modules are replaced by OneClient's mods; our UI/cosmetics stay.
- One HUD system (ours), one main menu (ours), one cosmetics renderer (ours).
- Windows-first; keep GPL-3.0; no telemetry/accounts/servers beyond existing
  launcher behavior.
