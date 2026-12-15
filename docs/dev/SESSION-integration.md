# SESSION-integration

## Done

- Phase 0: merged `agent/ui` (`f1cfa4a`) and `agent/core` (`14720af`) into
  `main`. README conflict resolved with the core version.
- Baseline build passes: `:platform:v1_8_9:build` ->
  `dragclient-1.8.9-0.1.7-beta.jar`.
- Electron 45.7.0 is installed in `launcher-app/node_modules`.
- Phase 1 code written: dual data-dir properties, canonical resolution,
  one-time legacy migration. **Not tested yet.**

## In progress

- Phase 2 (real module API). Nothing committed for it yet.

## Next

1. Test Phase 1 (launch once; check both `-D` flags in the log and that
   `instances/1.8.9/dragclient/profiles/default.json` appears).
2. Implement `tools/generate-modules.js` and `core/lib/mods.js`; target 95
   modules plus `client`.
3. Phases 3-6.

Full details and known problems: `handoff.md`.

## 2026-12-13 — optional 1.8.9 performance mods

Scope locked to 1.8.9; 1.21.4 is deferred (the launcher is hardcoded to 1.8.9).

Implemented:

- `core/data/external-mods.json` — opt-in catalogue, pinned by Modrinth
  `projectId`/`versionId`/`file`/`size`/`sha1`.
- `core/lib/external-mods.js` — `list/install/remove/setEnabled`,
  `safeMode.get/set`, `prepareLaunch/restore`. Reuses `lib/http.js` (resume,
  retry, SHA-1 + size check, atomic rename). Cache:
  `cache/mods/1.8.9/`. Safe mode moves catalogue jars to
  `instances/1.8.9/mods-disabled/` and restores them after the game exits.
- `core/index.js` — `mods.external.*`; `play()` calls `prepareLaunch()` before
  spawning and `restore()` on exit and on error.
- CLI — `mods external list|install|remove|enable|disable|safe-mode`.
- Tests — 11 new cases in `test/external-mods.test.js`; full suite **42/42**.

Verified for real (not mocked):

- All three candidate jars downloaded from Modrinth, SHA-1 checked, installed
  into `%APPDATA%\.dragclient\instances\1.8.9\mods\`.
- Launch with `dragclient-1.8.9-0.1.7-beta.jar` + Ksyxis 1.4.6 +
  Phosphor-Legacy 0.1.5: `Loading 7 mods`, Ksyxis ready, Drag Client ready
  (96 modules, 98 ms), textures created, window opened, **no mixin errors**.
- Current real mods folder: `dragclient-1.8.9-0.1.7-beta.jar`, `Ksyxis-1.4.6.jar`,
  `phosphor-legacy-0.1.5+1.8.9.jar`.

Rejected: **Legacy VanillaFix 1.0.9+1.8.9**. With it installed:

```
Mixin [dragclient.mixins.json:PlayerEntityRendererMixin from mod dragclient]
FAILED during APPLY
@At("INVOKE") on class_570::cool$armColor cannot inject into
class_570::method_10305(...) merged by
piper74.legacy.vanillafix.bugs.mixins.PlayerEntityRendererMixin with priority 1000
```

No FPS gain and it breaks startup, so it was removed from the catalogue and from
the instance.

Still open: FPS/p99 numbers per mod (no measurements yet, only load
compatibility), the Performance card in the UI (waits for the Phase 3 IPC work),
and the one-click preset for the in-house modules.

## 2026-12-15 — OptiFabric + OptiFine

Added two optional 1.8.9 mods, off by default:

- **OptiFabric 2.3.6+1.3.1-1.13.2** from Modrinth (project `FCvC00y3`, version
  `VxbRKwpM`), SHA-1 `978f7718dde66fed44f4a52968b4a9d62ca05059`, size 448470.
- **OptiFine 1.8.9 HD U M5** from the official OptiFine download page, SHA-1
  `d362d58a28f5373b141b9e426e8e160638bfafcd`, size 2585014. The launcher fetches
  the download page and resolves the `downloadx` link before download; it does
  not bundle the jar.

Verified:

- `node --test launcher-app/core/test/external-mods.test.js` -> 12/12.
- Real launcher-core install of both mods matched the pinned size and SHA-1.
- `:platform:v1_8_9:prodClient -Pselftest` passed with both jars in the run's
  mods folder. OptiFine loaded and the full self-test completed with exit 0.
- Dev `runClient` cannot load OptiFabric: its remapper fails on named-mapping
  conflicts (`renderDistance`, `rotate`) in this Yarn setup. The production
  path has no such conflict.
