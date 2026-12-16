# REQUIREMENTS.md

> Testable requirements derived from `.gsd/SPEC.md`.

## Requirements Matrix

| ID | Requirement | Source | Status |
|----|-------------|--------|--------|
| REQ-01 | Local Python (FastAPI) backend bound strictly to `127.0.0.1` wrapping `ProjectIntelligence/scripts/*.py` with path/ID validation and zero direct mutating JSON edits. | SPEC Goals 2, 4 & Constraints | Pending |
| REQ-02 | Clickable Windows launcher script (`Launch-AG-CF-Graph.bat` / `.ps1`) that starts the app and opens the default browser automatically, plus an in-browser **Shutdown App** button that cleanly terminates the server. | SPEC Goal 6 | Pending |
| REQ-03 | Project selector listing all registered `ProjectIntelligence` projects (`list-projects`) and loading normalized graph payloads (nodes, edges, categories, health metadata). | SPEC Goal 1 | Pending |
| REQ-04 | High-scale interactive graph canvas capable of rendering 2,000+ nodes and 4,000+ edges smoothly with pan/zoom, semantic zoom, layer toggles, category coding, and neighborhood Focus Mode. | SPEC Goal 1 | Pending |
| REQ-05 | Real-time file watcher on `ProjectIntelligence/Project/` and `backups/operations.log` streaming live updates over WebSocket/SSE to refresh the graph and live Agent Operations Log. | SPEC Goal 2 | Pending |
| REQ-06 | On-demand & debounced Health/Drift integration running `registry_validator.py` and `project_scanner.py --discover` / `--incremental`, surfacing stale, missing, orphan, and unregistered items visually on the canvas and in an Issues Queue. | SPEC Goal 2 | Pending |
| REQ-07 | Interactive Blast Radius & Impact Explorer backed by `dependency_analyzer.py` (`direct`, `reverse`, `transitive`, `*-impact`) highlighting incoming/outgoing hops and dimming unrelated nodes. | SPEC Goal 3 | Pending |
| REQ-08 | CSS & Styling Cascade Lens powered by `stylesheets.json` highlighting affected pages/components, CSS variables, selectors, and potential override conflicts. | SPEC Goal 3 | Pending |
| REQ-09 | Progressive Node Inspector Drawer mirroring `ProjectIntelligence` Levels 1–4 (`Overview`, `Interface`, `Relationships`, `Deep Metadata & Raw JSON`) with debounced global `Ctrl+K` search. | SPEC Goals 1, 3 | Pending |
| REQ-10 | Developer quick actions: **Copy Context for Agent** (selected node/cluster → `batch-get` CLI command or compact Level 1/2 summary) and **Open File in IDE** (`vscode://file/...` or local reveal). | SPEC Goal 3 | Pending |
| REQ-11 | Backup & Emergency Rollback Manager: list backups (`list-backups`), create named backup (`backup --label`), compute a pre-rollback **diff summary** (timestamp, operation, changed registries/records), and execute atomic rollback (`rollback`) behind a confirmation modal. | SPEC Goal 4 | Pending |
| REQ-12 | Import & Export Project Registry Files as `.md` or `.txt`: export the active project's registry into a structured `.md`/`.txt` document, and import a `.md`/`.txt` registry file into the viewer for inspection. | SPEC Goal 5 | Pending |
| REQ-13 | UI Design & Polish compliance: incorporate the user's provided UI reference example and pass `anti-ui-slop` / `impeccable` visual quality checks; keep implementation simple and modular per `ponytail` skill. | SPEC Constraints | Pending |
