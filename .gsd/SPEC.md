# SPEC.md — Project Specification

> **Status**: `FINALIZED`

## Vision
**AG-CF.Graph** (*AntiGravity-ComponentFunctionalities.Graph*) is a real-time, scalable localhost browser companion app for the `ProjectIntelligence` skill. It visualizes a selected project's six interconnected registries (`project_info`, `pages`, `components`, `functionalities`, `stylesheets`, `assets`) as an interactive, high-scale architectural graph capable of handling thousands of nodes, while giving developers live observability into AI agent mutations, health/drift diagnostics, portable `.md`/`.txt` registry import/export, and safe emergency rollback to previous registry snapshots.

## Goals
1. **Scalable Architectural Graph Visualization**: Render and smoothly navigate projects with thousands of nodes and edges (pages, components, functionalities, stylesheets, assets, external dependencies) without UI lag or unreadable hairball layouts.
2. **Real-Time Observability & Health Monitoring**: Continuously watch `ProjectIntelligence/Project/` and `backups/operations.log` for instant live graph updates and agent activity streaming, paired with on-demand / debounced source-file drift detection and validation (`project_scanner.py`, `registry_validator.py`).
3. **Diagnostic Lenses & Developer Workflows**: Provide interactive Blast Radius / Impact tracing (`dependency_analyzer.py`), CSS Cascade inspection, Jump-to-Code (IDE file opening), and Copy-Context-for-Agent (`batch-get` / compact context export).
4. **Emergency Recovery & Safe Maintenance Actions**: Support manual named backups, triggering incremental scans and validation, and emergency rollback to any historical backup snapshot with a pre-rollback diff summary and confirmation modal (`transaction_manager.py`).
5. **Portable `.md` / `.txt` Registry Import & Export**: Allow users to import and export Project Registry files as structured `.md` or `.txt` documents for offline inspection, sharing, or agent prompting.
6. **Zero-Friction Localhost Lifecycle**: Launch via a clickable Windows script that starts the local server and opens the browser automatically, and provide an in-browser **Shutdown App** button that cleanly terminates the backend process.

## Non-Goals (Out of Scope for v1.0)
- Direct CRUD editing of registry nodes, edges, or source code from the graph canvas (strictly read-only + approved maintenance/emergency actions via `ProjectIntelligence` scripts).
- Directly reading/writing registry JSON files outside `ProjectIntelligence`'s Python scripts for any mutating operation (Golden Rule #1).
- Continuous filesystem watching of every source file inside target repositories (Option 1 chosen: watch `ProjectIntelligence/` continuously; scan target repo source files on demand / debounced).
- Multi-user authentication, cloud deployment, or remote hosting (strictly `127.0.0.1` localhost).
- Modifying or deleting physical source files in tracked projects.

## Users
Solo developers and AI-assisted engineers using Antigravity (or Codex/Claude) with the `ProjectIntelligence` skill who want a live second-monitor architectural cockpit to monitor codebase structure, inspect dependency blast radius, verify registry health, and recover quickly if an agent corrupts registry state.

## Constraints
- **Architecture**: React + TypeScript (Vite) frontend served alongside a local Python (FastAPI) backend bound to `127.0.0.1`.
- **Single Source of Truth**: All registry reads/writes, scans, validations, dependency queries, and rollbacks MUST delegate to the existing `ProjectIntelligence/scripts/*.py` modules (`registry_manager.py`, `dependency_analyzer.py`, `project_scanner.py`, `registry_validator.py`, `transaction_manager.py`).
- **Scalability**: Graph rendering engine must handle 1,000–5,000+ nodes at interactive frame rates (WebGL/Canvas renderer such as Sigma.js or Cytoscape.js, or clustered progressive rendering, verified with synthetic large-graph benchmarks).
- **Platform**: Windows-first (PowerShell 5.1 / `.bat` clickable launcher script; clean process shutdown).
- **Engineering & UI Quality Standards**:
  - Use the `ponytail` skill principles for simple, clean, low-bloat code implementations.
  - Use `anti-ui-slop` and `impeccable` skills (tentative) for UI design verification to avoid generic or sloppy UI.
  - Final visual styling and layout details will incorporate the user's UI reference example once provided.
- **Security**: Bind strictly to `127.0.0.1`, validate all project IDs/paths against path traversal, and require explicit confirmation for destructive/mutating operations (e.g., rollback).

## Success Criteria
- [ ] Double-clicking the Windows launcher starts `AG-CF.Graph` and opens the app in the default browser in under 5 seconds; clicking **Shutdown App** cleanly terminates the server process.
- [ ] A synthetic project with 2,000+ nodes and 4,000+ edges loads, pans, zooms, filters, and highlights Blast Radius interactively without freezing the browser.
- [ ] Modifying a registry via `registry_manager.py` updates the open browser graph and Operations Log in real time (< 1 second) without a manual page refresh.
- [ ] Selecting any backup snapshot displays an accurate diff summary (timestamp, operation, changed registries/records) and executes an atomic rollback via `transaction_manager.py` upon confirmation.
- [ ] Users can run Validate, Incremental Scan, Named Backup, Blast Radius trace, CSS Cascade lens, Copy Context for Agent, Open in IDE, and Import/Export Registry `.md`/`.txt` files end-to-end with empirical proof.
