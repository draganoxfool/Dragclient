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
