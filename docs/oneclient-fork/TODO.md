# OneClient Fork — TODO / Phase Tracker

Branch: `feat/oneclient-fork`

- [x] **Phase 0 — Audit, branch, docs**
  - [x] Pin upstream OneClient commit and bundle metadata
  - [x] Audit current client packages, launcher call graph and old Legacy Fabric paths
  - [x] Write architecture/source/audit docs and phase log
- [ ] **Phase 1 — Fork and build multi-version client**
  - [ ] Vendor/fork OneClient under `client/` with GPL attribution
  - [ ] Configure Stonecutter matrix: 1.8.9 Ornithe + Fabric 1.21.1/1.21.11/26.1–26.4
  - [ ] Add DragClient mod identity/license and source layout
  - [ ] Remove old Legacy Fabric/1.21.4 platform builds
  - [ ] Build clean jars for the matrix
- [ ] **Phase 2 — Port DragClient presentation, cosmetics and motion blur**
  - [ ] Extract `gui/`, `hud/`, `render/`, `font/`, `cosmetic/`, `json/`, config support
  - [ ] Remove gameplay module dependencies
  - [ ] Add version adapters for Ornithe 1.8.9 and Fabric modern
  - [ ] Expose DragClient motion blur as an option in the motion blur module
  - [ ] Build 1.8.9 and modern jars with UI/cosmetics compiled in
- [ ] **Phase 3 — Generalize Rust launcher**
  - [ ] Version manifest and version picker
  - [ ] Ornithe 1.8.9 + Fabric modern loader installers
  - [ ] Per-version Java runtime resolution
  - [ ] Version-aware instances/mods/jars and bundle install
  - [ ] Remove Legacy Fabric code paths, metadata and legacy optional mods
  - [ ] Tests and docs
- [ ] **Phase 4 — Bundle integration and end-to-end launch**
  - [ ] Pin bundle manifests, hashes and sources
  - [ ] Exclude/disable conflicting visual mods
  - [ ] Motion blur mode integration
  - [ ] End-to-end launch verification (or documented pending Windows check)
- [ ] **Phase 5 — 1.8.9 Ornithe benchmark**
  - [ ] Benchmark harness and commands
  - [ ] Run vanilla / OneClient bundle / DragClient UI runs if a game session is possible
  - [ ] Document results or pending-compatible results
- [ ] **Phase 6 — Cleanup and docs**
  - [ ] Remove retired builds/dead references
  - [ ] Update README/docs/licensing
  - [ ] Full verification and final report
