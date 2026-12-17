# REQUIREMENTS.md

> Testable requirements derived from `.gsd/SPEC.md` and `.gsd/DESIGN.md`.

## Requirements Matrix

| ID | Requirement | Source | Status |
|----|-------------|--------|--------|
| REQ-01 | Zero-backend Vite + React + TypeScript localhost bridge (`vite.config.ts` bound strictly to `127.0.0.1`) serving canonical `ProjectIntelligence/Project/<id>/*.json` & `backups/` read-only under `/__pi/*`, with strict ID/path-traversal validation and `execFile('python', ...)` delegation only for approved `ProjectIntelligence/scripts/*.py` CLI actions. | SPEC Goals 2, 4 & Constraints | In Progress (Read-only bridge & validation Complete in Phase 1 `2-PLAN.md`; CLI triggers in Phases 3–4) |
| REQ-02 | Clickable Windows launcher script (`Launch-AG-CF-Graph.bat`) that starts the Vite localhost app and opens the default browser automatically, plus an in-browser **Shutdown App** button (`POST /__pi/shutdown`) that cleanly terminates the local process. | SPEC Goal 6 | Complete (Phase 1 `2-PLAN.md`) |
| REQ-03 | Project selector listing all registered `ProjectIntelligence` projects and client-side TypeScript normalizer converting canonical 6-file JSON bundles into deduplicated circular-ready graph nodes, directed edges, and broken-ref/missing-file diagnostics. | SPEC Goal 1 | Complete (Phase 1 `1-PLAN.md`, `2-PLAN.md`) |
| REQ-04 | High-scale **circular-node** interactive graph canvas (`Sigma.js` + `Graphology` WebGL) capable of rendering 2,000+ circular nodes and 4,000+ edges smoothly with pan/zoom, semantic zoom, layer toggles, category coding, and neighborhood Focus Mode. | SPEC Goal 1 & DESIGN.md | Complete (Phase 2 `1-PLAN.md`, `2-PLAN.md`, `4-PLAN.md`) |
| REQ-05 | Real-time file watcher using Vite's built-in watcher (`server.watcher`) + WebSocket custom events over `ProjectIntelligence/Project/` and `backups/operations.log` to refresh the graph and live Agent Operations Log. | SPEC Goal 2 | Pending |
| REQ-06 | On-demand & debounced Health/Drift integration running `registry_validator.py` and `project_scanner.py --discover` / `--incremental`, surfacing stale, missing, orphan, and unregistered items visually on the circular graph and in an Issues Queue. | SPEC Goal 2 | Pending |
| REQ-07 | Interactive client-side Blast Radius & Impact Explorer (`direct`, `reverse`, `transitive`) over canonical registries highlighting incoming/outgoing hops and dimming unrelated nodes. | SPEC Goal 3 | Pending |
| REQ-08 | Client-side CSS & Styling Cascade Lens powered by `stylesheets.json` highlighting affected pages/components, CSS variables, selectors, and potential override conflicts. | SPEC Goal 3 | Pending |
| REQ-09 | Progressive Node Inspector Drawer mirroring `ProjectIntelligence` Levels 1–4 (`Overview`, `Interface`, `Relationships`, `Deep Metadata & Raw JSON`) with debounced global `Ctrl+K` search. | SPEC Goals 1, 3 | Complete (Phase 2 `2-PLAN.md`, `3-PLAN.md`, `4-PLAN.md`) |
| REQ-10 | Developer quick actions: **Copy Context for Agent** (selected node/cluster → `batch-get` CLI command or compact Level 1/2 summary) and **Open File in IDE** (`vscode://file/...` or local reveal). | SPEC Goal 3 | Pending |
| REQ-11 | Backup & Emergency Rollback Manager: list backups, create named backup (`transaction_manager.py backup --label`), compute a client-side pre-rollback **diff summary** (timestamp, operation, changed registries/records), and execute atomic rollback (`transaction_manager.py rollback`) behind a confirmation modal. | SPEC Goal 4 | Pending |
| REQ-12 | Import & Export Project Registry Files as `.md` or `.txt`: export the active project's registry into a structured `.md`/`.txt` document, and import a `.md`/`.txt` registry file into the viewer for inspection. | SPEC Goal 5 | Pending |
| REQ-13 | UI Design & Polish compliance: circular graph nodes, dark matte black/gray palette with restrained purple accent (`#8b5cf6`) per `.gsd/DESIGN.md`, `anti-ui-slop` / `impeccable` (`Operate` mode) visual checks, and simple modular code per `ponytail`. | SPEC Constraints & DESIGN.md | Pending |
