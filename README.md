# AG-CF.Graph

**AG-CF.Graph** (*AntiGravity-ComponentFunctionalities.Graph*) is a zero-backend localhost companion workbench for the `ProjectIntelligence` skill. It reads the six canonical JSON registries (`project_info.json`, `pages.json`, `components.json`, `functionalities.json`, `stylesheets.json`, `assets.json`) and backup snapshots under `ProjectIntelligence/` directly, rendering interactive **circular-node** dependency graphs alongside real-time telemetry, diagnostic lenses, agent context exports, portable `.md`/`.txt` snapshots, and emergency rollback workflows.

---

## Quick Start

### Windows Launcher (Recommended)

1. Double-click `Launch-AG-CF-Graph.bat`.
   - Verifies `node` is in `PATH`.
   - Installs dependencies (`npm install`) automatically on first launch if `node_modules/` does not exist.
   - Starts Vite bound strictly to `127.0.0.1:5173` and opens `http://127.0.0.1:5173` in your default browser.
2. To stop the server cleanly, click **Shutdown** → **Confirm Exit** in the top bar (invokes confirmed `POST /__pi/shutdown`, disposes the file watcher, and exits the local Vite process).

### CLI Launch

```powershell
npm install
npm run dev
```

Then open `http://127.0.0.1:5173`.

#### Optional Environment Overrides

| Variable | Purpose | Default |
|---|---|---|
| `PI_DATA_DIR` | Override `ProjectIntelligence` data root (`Project/` and `backups/`) | `~/.gemini/config/skills/ProjectIntelligence` |
| `PI_PYTHON` | Explicit Python 3 executable path for delegated scanner/rollback scripts | Auto-probed (`python`, `py -3`, `python3` on Windows; `python3`, `python` elsewhere) |

If `ProjectIntelligence/Project/` has no registered projects yet, register a codebase first:

```powershell
python "~/.gemini/config/skills/ProjectIntelligence/scripts/registry_manager.py" create-project my-app --root-path "C:/path/to/repo" --name "My App" --description "Project summary" --scan
```

---

## Architecture & Security Model

- **Zero-Backend Single Process**: Vite (`vite.config.ts`) + React 19 + TypeScript 7 bound strictly to `host: '127.0.0.1'` (`port: 5173`). No FastAPI or external database server.
- **Canonical JSON Local Bridge (`server/piBridgePlugin.ts`)**:
  - Read-only JSON & diagnostic routes under `/__pi/*`: `GET /__pi/health`, `GET /__pi/projects`, `GET /__pi/projects/:projectId/registries`, `GET /__pi/projects/:projectId/validate`, `GET /__pi/projects/:projectId/drift`, `GET /__pi/projects/:projectId/backups`, `GET /__pi/projects/:projectId/backups/:backupId`, `GET /__pi/projects/:projectId/reconcile`, and `GET /__pi/operations`.
  - Confirmed maintenance/control routes: `POST /__pi/projects/:projectId/scan` (`X-AG-Action: scan`), `POST /__pi/projects/:projectId/backups` (`X-AG-Action: backup`), `POST /__pi/projects/:projectId/rollback` (`X-AG-Action: rollback` + `X-AG-Confirm: rollback`), `POST /__pi/projects/:projectId/reconcile` (`X-AG-Action: reconcile`), and `POST /__pi/shutdown` (`X-AG-Confirm: shutdown`).
- **Real-Time Sync (`server/piWatcher.ts`)**: Uses Vite's `chokidar` watcher over `ProjectIntelligence/Project/` (filtering strictly to the 6 canonical JSON files and ignoring `.tmp` files) and `backups/operations.log`, broadcasting debounced WebSocket events (`pi:registry-changed`, `pi:operations-updated`).
- **Path, ID & Process Safety**:
  - Enforces `Host` localhost checks (`127.0.0.1`, `localhost`, `::1`), strict `PROJECT_ID_PATTERN` / `BACKUP_ID_PATTERN` path-traversal rejection, and a per-project `409` mutation lock.
  - Never writes registry JSON files directly from the browser; maintenance/rollback routes delegate exclusively via `execFile(..., { shell: false })` to an explicit 3-script allowlist (`registry_validator.py`, `project_scanner.py`, `transaction_manager.py`).
  - **Open in IDE** builds sanitized `vscode://file/...` URIs, rejecting URL scheme injections, UNC paths, and `..` traversal segments.

---

## Core Capabilities

- **Circular-Node WebGL Graph (`Sigma` + `Graphology`)**: Renders strictly circular nodes (`sdfCircle` WebGL primitives) with degree-clamped radii, directional arrowheads, and animated marching dashed edges along the selected node's connections, benchmarked at `2,500+` nodes / `5,000+` edges.
- **Layouts, Layer Toggles & Camera Controls**: Switch between deterministic `Tiered` and `Radial` layouts, toggle category visibility (`Pages`, `Components`, `Functionalities`, `Stylesheets`, `Assets`, `External`), and zoom/fit via `+`, `−`, and `Fit`.
- **Search, Focus Mode & Keyboard Shortcuts**:
  - `Ctrl+K`: Focus the `150ms`-debounced multi-field search combobox (supports `ArrowUp` / `ArrowDown` / `Enter` / `Escape`).
  - `All` / `1-hop` / `2-hop`: Isolate the selected node's undirected neighborhood via BFS Focus Mode.
  - `Escape`: Outside text inputs, unwinds sequentially from Focus depth → active diagnostic lens (`Architecture`) → selected node.
- **Diagnostic Lenses (`LensBar`)**:
  - `Architecture`: Standard circular-node dependency topology.
  - `Blast Radius`: Client-side direct and transitive impact tracing (reachable dependents, impacted pages, and entry points).
  - `CSS Cascade`: Stylesheet variables, class selectors, consumer relationships, and override collision warnings.
  - `Health`: Overlays validation errors (`missing`), hash/source drift (`stale`), orphan records (`orphan`), and clean records (`valid`).
- **Progressive Level 1–4 `NodeInspector`**: Displays `L1 — Overview`, `L2 — Interface`, `L3 — Relationships` (clickable incoming/outgoing chips), and `L4 — Metadata & Raw JSON`, plus quick actions for **Blast Radius**, **Copy Context** (compact Level 1–2 Markdown + 1-hop neighbors), **Copy batch-get** (`registry_manager.py batch-get` CLI command), and **Open in IDE**.
- **`TelemetryDrawer`**: Collapsible bottom drawer containing the filterable **Issues Queue** (`Validate`, `Check Drift`, `Sync Incremental`, `Reconcile…`) and real-time **Operations Log** (`Active Project` / `All Projects`).
- **Backups, Emergency Rollback & Reconciliation (`BackupRollbackView`)**: Create named snapshots, preview client-side pre-rollback JSON diffs (`Added` / `Removed` / `Modified` counts and field/record changes), restore snapshots atomically via confirmation dialog, and run `Reconcile` (`Preview Reconcile (Dry-Run)` / `Apply Reconcile` with optional `--prune-missing`, never touching source files).
- **`.md` / `.txt` Registry Import & Export (`PortabilityView`)**: Export any project bundle as Markdown (`.md`) or plain text (`.txt`) with human-readable sections plus an embedded v1 JSON snapshot, and import files or pasted text (`exact` JSON or fallback `parsed` section parser) into strictly **Read-Only Imported Snapshot** mode (live sync and mutations disabled until **Exit Snapshot**).

---

## ProjectIntelligence Python Scanner CLI Reference

Scripts live under `%USERPROFILE%\.gemini\config\skills\ProjectIntelligence\scripts\`:

```powershell
# Incremental hash-based sync (default sync mode)
python "%USERPROFILE%\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py" <project> --incremental

# Full source re-parse while preserving AI-curated metadata
python "%USERPROFILE%\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py" <project> --full

# Reconcile preview (read-only) and atomic apply (optional --prune-missing)
python "%USERPROFILE%\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py" <project> --reconcile --dry-run --json
python "%USERPROFILE%\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py" <project> --reconcile --apply
python "%USERPROFILE%\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py" <project> --reconcile --apply --prune-missing

# Skip registering files missing @type:/@description: doc headers
python "%USERPROFILE%\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py" <project> --incremental --require-headers

# Read-only registry validation & dependency analysis
python "%USERPROFILE%\.gemini\config\skills\ProjectIntelligence\scripts\registry_validator.py" <project>
python "%USERPROFILE%\.gemini\config\skills\ProjectIntelligence\scripts\dependency_analyzer.py" cycles <project>
python "%USERPROFILE%\.gemini\config\skills\ProjectIntelligence\scripts\dependency_analyzer.py" context <project> <record_id>
```

---

## Verification Commands

```powershell
# TypeScript type-check
npm run typecheck

# Full Vitest suite (uses --maxWorkers=2 for deterministic Windows timings)
npm test

# Production TypeScript check + Vite bundle build
npm run build

# ProjectIntelligence Python scanner & transaction unit tests
python -m unittest discover -s "%USERPROFILE%\.gemini\config\skills\ProjectIntelligence\tests" -v
```
