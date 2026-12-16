# ROADMAP.md

> **Current Phase**: Not started
> **Milestone**: v1.0 — AG-CF.Graph Companion App

## Must-Haves (from SPEC)
- [ ] Localhost FastAPI backend wrapping `ProjectIntelligence/scripts/*.py` (read-only + approved maintenance/emergency actions)
- [ ] Clickable Windows launcher + in-browser clean Shutdown button
- [ ] High-scale interactive graph canvas (2,000+ nodes smooth)
- [ ] Real-time WebSocket/SSE watcher for `ProjectIntelligence/Project/` & `backups/operations.log`
- [ ] Blast Radius Explorer, CSS Cascade Lens, Health/Drift overlay, & Level 1–4 Inspector
- [ ] Backup manager + Emergency Rollback with pre-rollback Diff Summary & confirmation modal
- [ ] Import & Export Project Registry files as `.md` or `.txt`
- [ ] UI aligned with user's upcoming UI reference + `anti-ui-slop` / `impeccable` review

## Phases

### Phase 1: Foundation, Backend API & App Lifecycle
**Status**: ⬜ Not Started
**Objective**: Scaffold the React + TypeScript (Vite) frontend and Python (FastAPI) localhost backend wrapping `ProjectIntelligence/scripts/*.py`, implement project discovery/graph serialization APIs, secure `127.0.0.1` binding, clickable Windows launcher script, and clean in-browser Shutdown endpoint.
**Requirements**: REQ-01, REQ-02, REQ-03

### Phase 2: Scalable Graph Engine & Core Workbench UI
**Status**: ⬜ Not Started
**Objective**: Build the high-scale graph canvas (benchmarked for 2,000+ nodes), 3-pane workbench shell aligned with the user's UI reference example, category encoding, layer toggles, debounced `Ctrl+K` global search, Focus Mode, and the Level 1–4 Progressive Inspector Drawer.
**Requirements**: REQ-04, REQ-09
**Notes**: Run `/discuss-phase 2` once the user shares their UI example and to finalize the high-scale graph renderer choice (e.g., Sigma.js vs. Cytoscape.js vs. hybrid).

### Phase 3: Real-Time Monitoring, Health/Drift & Diagnostic Lenses
**Status**: ⬜ Not Started
**Objective**: Add `watchdog` + WebSocket/SSE real-time streaming for `ProjectIntelligence/Project/` and `backups/operations.log`, live Agent Activity Log drawer, on-demand Validate & Incremental Scan triggers with canvas health overlays, Blast Radius / Impact Explorer, and CSS Cascade Lens.
**Requirements**: REQ-05, REQ-06, REQ-07, REQ-08

### Phase 4: Emergency Rollback, Agent Workflows & `.md`/`.txt` Import/Export
**Status**: ⬜ Not Started
**Objective**: Implement the Backup & Emergency Rollback Manager with structured pre-rollback diff summaries and confirmation modal, Copy-Context-for-Agent (`batch-get`), Jump-to-Code IDE links, and Project Registry `.md`/`.txt` import & export.
**Requirements**: REQ-10, REQ-11, REQ-12

### Phase 5: UI Quality Audit, Scale Verification & Release Polish
**Status**: ⬜ Not Started
**Objective**: Audit UI against `anti-ui-slop` and `impeccable` standards, refactor/simplify per `ponytail` principles, run 2,000+ node stress tests, verify launcher/shutdown end-to-end on Windows, and finalize documentation and `update-logs.md`.
**Requirements**: REQ-13
