# SPEC.md — Project Specification

> **Status**: `FINALIZED`

## Vision
**AG-CF.Graph** (*AntiGravity-ComponentFunctionalities.Graph*) is a real-time, scalable, zero-backend localhost browser companion app for the `ProjectIntelligence` skill. It relies directly on the canonical JSON records in `ProjectIntelligence/Project/` and `ProjectIntelligence/backups/`, visualizing a selected project's six interconnected registries (`project_info`, `pages`, `components`, `functionalities`, `stylesheets`, `assets`) as an interactive **circular-node** architectural graph capable of handling thousands of nodes, while giving developers live observability into AI agent mutations, health/drift diagnostics, portable `.md`/`.txt` registry import/export, and safe emergency rollback to previous registry snapshots.

## Goals
1. **Scalable Circular-Node Graph Visualization**: Render and smoothly navigate projects with thousands of **circular nodes** and edges (pages, components, functionalities, stylesheets, assets, external dependencies) without UI lag or unreadable hairball layouts.
2. **Real-Time Observability & Health Monitoring**: Continuously watch `ProjectIntelligence/Project/` and `backups/operations.log` via Vite's local file watcher + WebSocket for instant live graph updates and agent activity streaming, paired with on-demand / debounced validation and source-file drift detection (`registry_validator.py`, `project_scanner.py`).
3. **Diagnostic Lenses & Developer Workflows**: Provide client-side Blast Radius / Impact tracing, CSS Cascade inspection, Jump-to-Code (IDE file opening), and Copy-Context-for-Agent (`batch-get` / compact context export) directly over the canonical registry records.
4. **Emergency Recovery & Safe Maintenance Actions**: Support manual named backups, triggering incremental scans and validation, and emergency rollback to any historical backup snapshot with a client-side pre-rollback diff summary and confirmation modal delegating to `transaction_manager.py`.
5. **Portable `.md` / `.txt` Registry Import & Export**: Allow users to import and export Project Registry files as structured `.md` or `.txt` documents for offline inspection, sharing, or agent prompting.
6. **Zero-Friction Localhost Lifecycle**: Launch via a clickable Windows script that starts the local Vite app and opens the browser automatically, and provide an in-browser **Shutdown App** button that cleanly terminates the local process.

## Non-Goals (Out of Scope for v1.0)
- Separate backend server frameworks (no FastAPI or standalone Python API server).
- Direct CRUD editing of registry nodes, edges, or source code from the graph canvas (strictly read-only + approved maintenance/emergency actions via `ProjectIntelligence` scripts).
- Directly writing/mutating registry JSON files outside `ProjectIntelligence`'s Python scripts (Golden Rule #1).
- Continuous filesystem watching of every source file inside target repositories (Option 1 chosen: watch `ProjectIntelligence/` continuously; scan target repo source files on demand / debounced).
- Multi-user authentication, cloud deployment, or remote hosting (strictly `127.0.0.1` localhost).
- Modifying or deleting physical source files in tracked projects.

## Users
Solo developers and AI-assisted engineers using Antigravity (or Codex/Claude) with the `ProjectIntelligence` skill who want a live second-monitor architectural cockpit to monitor codebase structure, inspect dependency blast radius, verify registry health, and recover quickly if an agent corrupts registry state.

## Constraints
- **Zero-Backend Architecture**: Single-process **Vite + React + TypeScript** localhost app bound strictly to `127.0.0.1`. A lightweight Vite local plugin in `vite.config.ts` (using Node built-ins `node:fs/promises`, `node:path`, `node:os`, `node:child_process` + Vite's built-in watcher/WebSocket) serves canonical `ProjectIntelligence/Project/` & `backups/` JSON files read-only under `/__pi/*`, pushes real-time file-change events, handles clean server shutdown (`POST /__pi/shutdown`), and invokes `ProjectIntelligence/scripts/*.py` via `execFile` only when explicitly triggered (rollback, manual backup, incremental scan, validate).
- **Single Source of Truth**: Canonical JSON files under `ProjectIntelligence/Project/<ProjectID>/` are authoritative for read-only graph construction, Blast Radius traversal, CSS Cascade analysis, Health/Broken-Ref checks, Pre-Rollback JSON Diff Summary, Search, Level 1–4 Inspector, and `.md`/`.txt` Import/Export in client-side TypeScript; any mutating/maintenance action MUST delegate to `ProjectIntelligence/scripts/*.py` (`transaction_manager.py`, `project_scanner.py`, `registry_validator.py`).
- **Scalability**: Graph rendering engine must handle 1,000–5,000+ **circular nodes** at interactive frame rates (WebGL/Canvas circular primitives such as Sigma.js + Graphology, verified with synthetic large-graph benchmarks).
- **Visual & Graph Design**:
  - **Circular Nodes**: Every node rendered in the graph MUST be circular.
  - **Dark Grayscale/Black + Restrained Purple Accent**: Matte black / dark charcoal / slate surfaces (`~92%+` neutral dark grays), crisp `1px` borders, high-contrast off-white/muted-gray typography, with **purple (`#8b5cf6` / `#7c3aed`) used sparingly** on high-signal focal points only (the `AG-CF.Graph` logo mark, active navigation/selection state, and select primary/hero cards) — no overused purple washes or generic SaaS gradients. See `.gsd/DESIGN.md`.
- **Platform**: Windows-first (`.bat` clickable launcher script; clean process shutdown).
- **Engineering & UI Quality Standards**:
  - Use the `ponytail` skill principles for simple, clean, low-bloat code implementations.
  - Use `anti-ui-slop` and `impeccable` (`Operate` mode) skills for UI design verification to avoid generic or sloppy UI.
- **Security**: Bind strictly to `127.0.0.1`, validate all project IDs/paths against path traversal, and require explicit confirmation for destructive/mutating operations (e.g., rollback, shutdown).

## Success Criteria
- [ ] Double-clicking the Windows launcher starts `AG-CF.Graph` and opens the app in the default browser in under 5 seconds; clicking **Shutdown App** cleanly terminates the server process.
- [ ] A synthetic project with 2,000+ circular nodes and 4,000+ edges loads, pans, zooms, filters, and highlights Blast Radius interactively without freezing the browser.
- [ ] Modifying a registry via `registry_manager.py` updates the open browser graph and Operations Log in real time (< 1 second) without a manual page refresh.
- [ ] Selecting any backup snapshot displays an accurate client-side diff summary (timestamp, operation, changed registries/records) and executes an atomic rollback via `transaction_manager.py` upon confirmation.
- [ ] Users can run Validate, Incremental Scan, Named Backup, Blast Radius trace, CSS Cascade lens, Copy Context for Agent, Open in IDE, and Import/Export Registry `.md`/`.txt` files end-to-end with empirical proof.
