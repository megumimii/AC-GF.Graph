# ROADMAP.md

> **Current Phase**: Phase 5 — Complete (Milestone v1.0 Complete)
> **Milestone**: v1.0 — AG-CF.Graph Companion App

## Must-Haves (from SPEC)
- [x] Zero-backend Vite + React + TypeScript localhost bridge serving canonical `ProjectIntelligence` registries read-only + CLI delegation for approved actions (Phase 1 base bridge complete; CLI triggers in Phases 3–4)
- [x] Clickable Windows launcher + in-browser clean Shutdown button
- [x] High-scale **circular-node** WebGL graph canvas (2,000+ nodes smooth) in dark gray/black + restrained purple theme
- [x] Real-time Vite WebSocket watcher for `ProjectIntelligence/Project/` & `backups/operations.log`
- [x] Client-side Blast Radius Explorer, CSS Cascade Lens, Health/Drift overlay, & Level 1–4 Inspector (Level 1–4 Inspector complete in Phase 2; Lenses & Health/Drift complete in Phase 3)
- [x] Backup manager + Emergency Rollback with client-side pre-rollback Diff Summary & confirmation modal (`transaction_manager.py`)
- [x] Import & Export Project Registry files as `.md` or `.txt`
- [x] UI aligned with `.gsd/DESIGN.md` + `anti-ui-slop` / `impeccable` (`Operate` mode) review

## Phases

### Phase 1: Foundation, Canonical Registry Bridge & App Lifecycle
**Status**: ✅ Complete (Verified 8/8 must-haves — see `.gsd/phases/1/VERIFICATION.md`)
**Objective**: Scaffold the Vite + React + TypeScript localhost app with `.gsd/DESIGN.md` dark/purple CSS tokens, implement the zero-backend Vite canonical registry bridge (`server/piBridgePlugin.ts`), build the client-side canonical JSON-to-circular-graph normalizer, project selector/overview shell, clickable Windows launcher, and clean in-browser Shutdown endpoint.
**Requirements**: REQ-01, REQ-02, REQ-03

### Phase 2: Scalable Circular-Node Graph Engine & Dark/Purple Workbench UI
**Status**: ✅ Complete (Verified 9/9 must-haves — see `.gsd/phases/2/VERIFICATION.md`)
**Objective**: Build the high-scale WebGL circular-node graph canvas (`Sigma.js` + `Graphology`, benchmarked for 2,000+ circular nodes), 3-pane Obsidian Telemetry Workbench shell matching `.gsd/DESIGN.md`, category encoding, layer toggles, debounced `Ctrl+K` global search, Focus Mode, and the Level 1–4 Progressive Inspector Drawer.
**Requirements**: REQ-04, REQ-09

### Phase 3: Real-Time Registry Watcher, Health/Drift & Client-Side Diagnostic Lenses
**Status**: ✅ Complete (Verified 16/16 must-haves — see `.gsd/phases/3/VERIFICATION.md`)
**Objective**: Add Vite Chokidar + WebSocket real-time streaming for `ProjectIntelligence/Project/` and `backups/operations.log`, live Agent Operations Log drawer, on-demand Validate & Incremental Scan triggers with canvas health overlays, client-side Blast Radius / Impact Explorer, and CSS Cascade Lens.
**Requirements**: REQ-05, REQ-06, REQ-07, REQ-08

### Phase 4: Emergency Rollback (Client-Side Diff + CLI Restore), Agent Workflows, `.md`/`.txt` Import/Export & Python Scanner Gaps
**Status**: ✅ Complete (Verified 16/16 must-haves — see `.gsd/phases/4/VERIFICATION.md`)
**Objective**: Close the 6 remaining Python scanner gaps in `ProjectIntelligence/scripts/` (`@type`/`@description` header classification, deterministic registration order, `--reconcile --dry-run`/`--apply` with stale-edge pruning, broken local imports & circular dependency detection, cross-file CSS classname/dynamic analysis, and compact `context` retrieval), and build the `AG-CF.Graph` Backup & Emergency Rollback Manager with client-side pre-rollback diff summaries (`transaction_manager.py`), Reconcile Dry-Run/Apply controls, Copy-Context-for-Agent (`batch-get`), Jump-to-Code IDE links, and Project Registry `.md`/`.txt` import & export.
**Requirements**: REQ-10, REQ-11, REQ-12, REQ-14

### Phase 5: UI Craft Audit (`anti-ui-slop` / `impeccable`), Scale Verification & Release Polish
**Status**: ✅ Complete (Verified 9/9 must-haves — see `.gsd/phases/5/VERIFICATION.md`)
**Objective**: Audit UI against `anti-ui-slop` and `impeccable` standards, refactor/simplify per `ponytail` principles, run 2,000+ circular-node stress tests, verify launcher/shutdown end-to-end on Windows, and finalize documentation and `update-logs.md`.
**Requirements**: REQ-13
