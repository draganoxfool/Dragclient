# Audit — Phase 0

## Repository state at start

- Branch created: `feat/oneclient-fork` from `main` (`c6dc5fc`).
- Existing launcher is the Rust/Tauri app in `launcher-app/`:
  - `launcher-core`: accounts/auth, cosmetics, crypto, events, external mods,
    fabric, http, java, launch, mods, paths, releases, util, versions, zip.
  - `src-tauri`: Tauri commands and app glue.
  - `renderer`: existing launcher UI (keep look; update version text/controls).
  - `data/modules.json`: old 97-module catalogue.
  - `data/external-mods.json`: Legacy Fabric optional mods (Ksyxis,
    Phosphor-Legacy, OptiFabric, OptiFine).
- Current Java client:
  - Shared `core/` (320 Java files across modules, UI, cosmetics, render).
  - `platform/v1_8_9/` on Legacy Fabric / Java 8.
  - `platform/v1_21_4/` on Fabric 1.21.4.
  - Root Gradle uses `net.fabricmc.fabric-loom-remap` and `legacy-looming`.

## Launcher hardcoded assumptions to remove

- `launcher-core/src/lib.rs`: `pub const VERSION: &str = "1.8.9"`; install/play
  validate only that version; default runtime component `jre-legacy`;
  status strings say "Preparing Minecraft 1.8.9".
- `launcher-core/src/fabric.rs`: `META` points at
  `https://meta.legacyfabric.net/v2/versions/loader`; cache/profile names say
  Legacy Fabric; default loader 0.18.3.
- `launcher-core/src/java.rs`: `RUNTIME_INDEX` + `jre-legacy`, all error text
  says Java 8 / 1.8.9.
- `launcher-core/src/paths.rs`: instance path hardcoded to `instances/1.8.9`,
  natives path `versions/1.8.9/natives`.
- `launcher-core/src/mods.rs`: target filename `dragclient-1.8.9.jar`.
- `launcher-core/src/external_mods.rs`: cache/record tied to 1.8.9 Legacy
  Fabric catalogue.
- `launcher-app/src-tauri/src/lib.rs` and `renderer/`: hardcoded 1.8.9
  setup/status labels.
- Tests in `launcher-core/tests/core_tests.rs` exercise old module/profile and
  external mod behaviour; update alongside new manifest-driven logic.

## Client extraction boundary

Keep (presentation/cosmetics):

- `gui/` (screen/widgets), `hud/`, `render/` (including GPU PostFx/motion blur),
  `font/`, `cosmetic/`, `json/`, minimal config/profile helpers, `util/` math
  and time helpers, `api/` interfaces where needed.
- Our motion blur implementation: `MotionBlurMath`, `PostFx`, and the 1.8.9
  LWJGL2 `MotionBlur189` renderer. Expose it as a selectable mode in the new
  motion blur module, mutually exclusive with OneClient/PolyBlur.

Drop (replaced by OneClient bundles):

- `modules/` feature implementations and module management tied to gameplay.
- Version-specific platform modules (`platform/v1_8_9`, `platform/v1_21_4`).

UI files currently reference module classes in a few places
(`AppearancePage`, `ModMenuScreen`, `HudManager`, `HudStyle`, `LinesElement`,
`HudElement`, `ConfigManager`, `SkyRenderer`). These references must be removed
or replaced with UI-local settings while porting.

## Upstream fork assessment

OneClient is a compact Kotlin/Java Fabric mod (bundle updater + bundle manager
UI, `BundleService`, `BundleUpdater`, bundle screens) with a Stonecutter build
for the exact target matrix. It does not itself contain gameplay modules; those
ship in its `.mrpack` bundles from DataStorageV2. Forking it gives us the
multi-version build/toolchain and bundle compatibility, while DragClient
UI/cosmetics are added as our own source package and OneClient's visual layers
are disabled/replaced.

## Phase 0 result

- Plan and prompt include the motion blur option requirement.
- Phased docs/tracker created under `docs/oneclient-fork/`.
- No source code changes yet outside docs/plan/prompt.
