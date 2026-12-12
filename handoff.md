# Handoff — Drag Client integration

Branch `main`, commit `91b87f6`, pushed to `origin/main`. Working tree is clean
apart from untracked tool/briefing folders.

Stop point: Phase 2 (real module API) is next. Nothing is half-written.

## Done and pushed

- `agent/ui` and `agent/core` merged. Do not merge again.
- Build passes: `:platform:v1_8_9:build` ->
  `dragclient-1.8.9-0.1.7-beta.jar`.
- Java packages `dev.dragclient`, mod id `dragclient`, resources under
  `assets/dragclient/`. Old server/store/API code is gone; cosmetics are local.
- Phase 1 data directory is finished and committed:
  - `state.resolveClientData()` prefers `<instance>/dragclient`, then
    `<instance>/coolclient`, else `<instance>/dragclient`.
  - `migrateLegacyClientData()` moves `profiles`, `client.json`,
    `cosmetics.json`, `cosmetics/`, `waypoints.json`, `skyboxes/` once and
    logs it. Called at the start of `core.play()`.
  - `launch.js` passes `-Ddragclient.dataDir` and `-Dcoolclient.dataDir` with
    the resolved path.
  - `ConfigManager` reads `dragclient.dataDir`, then `coolclient.dataDir`,
    then `<gameDir>/dragclient`.
  - Not tested with a real `instances` folder; test with a fake folder.
- Electron 45.7.0 is installed in `launcher-app/node_modules`.

## Next: Phase 2 — real module API

Facts found today:

- `Modules.java` has **103** `m.register(new X())` calls; all registrations are
  direct (including nested classes like `UtilityModules.ChatTweaks`).
- Constructors call `super("Name", "Description", Category.X, Feature...)`.
  `keepId("...")` and `enabledByDefault()` appear in constructor bodies.
- `Feature.java` has no `CLIENT`; CLIENT is a `Category` (`ClientSettings`).
  Allowed 1.8.9 features: `OLD_ANIMATIONS`, `MOUSE_DELAY_FIX`, `BORDERLESS`,
  `TEXTURE_ANIMATIONS`, `MOTION_BLUR`.
- Target: 95 modules plus `client` = 96.

Plan for tomorrow, in order:

1. Write `launcher-app/core/tools/generate-modules.js`:
   - Walk `core/src/main/java/dev/dragclient/core/modules/**`.
   - Read ordered registrations from `Modules.java`.
   - For each class, find its constructor, parse `super(...)` args with a
     quote-aware splitter, read `keepId`, `enabledByDefault`, and features.
   - Drop modules that need a feature outside the 1.8.9 set.
   - Id rule: lower-case name, runs of non-alphanumerics -> `_`, trim `_`.
   - Category map: HUD->hud, COMBAT->pvp, VISUAL->visual,
     MECHANIC/UTILITY/PERFORMANCE->utility. Drop `Category.CLIENT`.
   - Write `launcher-app/core/data/modules.json` and support `--check`.
   - Fail on duplicate ids or when the count is not 95.
2. Add `launcher-app/core/lib/mods.js` with `list()` and
   `toggle(id, enabled)`; use the active profile, keep every other key,
   write with `util.writeJsonAtomic`, refuse while `state.lastProcess` is
   alive, and return the fresh list.
3. Export from `index.js`; add CLI `mods list|enable|disable`.
4. Add tests (shape, persistence, unknown id, non-default profile, corrupt
   profile backup, legacy folder migration, preserving other settings).

Then Phases 3-6: IPC wiring, in-game HUD theme, packaging, QA/docs.

## Known traps

- `node launcher-app/core/cli.js play ... --dry-run` hangs: it installs before
  it prints the command. Test the dry run after an install.
- No real 1.8.9 profile exists on this machine yet, so ids cannot be compared
  to a profile until the game runs once. Validate count and uniqueness first.
- A stash `pre-merge` with old screenshot moves still exists; drop it if not
  needed.
- Untracked `.tools/`, `.agents/`, `Design/`, `prompt*.md`, and root
  `package.json` are working files; do not commit them.

## Rules

GPL-3.0, NOTICE and upstream credit stay. No server, telemetry, auto-update,
token logging or cheating modules. `launcher-app/core` must not import
Electron. Commit after each phase.
