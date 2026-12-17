# Phase 3 Research — Real-Time Sync, Live Analysis Lenses & Health Telemetry

> Discovery Level 2 research for AG-CF.Graph Phase 3 (Zero-Backend Vite 8 + React 19 + Sigma v4 + ProjectIntelligence Python bridge).
> Every technical claim below is verified against workspace files, `node_modules/vite` (v8.4.4), real `ProjectIntelligence` scripts/registries, or empirical execution on Windows.

---

## 1. Vite 8 `server.watcher` + `server.ws` + `import.meta.hot` on Windows

### Verified Internals (`vite@8.4.4`)
- **Watcher engine**: Vite 8 bundles `chokidar@^3.6.0` (`package.json` inside `node_modules/vite`), creating `server.watcher` via `makeWatcherCloseFinal(import_chokidar.watch(...))` unless `config.server.watch === null` (which yields a `NoopWatcher`) (`node_modules/vite/dist/node/chunks/node.js:16919-16941`, `26089-26094`; `node_modules/vite/dist/node/index.d.ts:2580-2585`).
- **Watching outside workspace root on Windows**: Empirically verified on Windows with `vite@8.4.4`: calling `server.watcher.add([projectsRoot, backupsRoot])` watches directories outside `server.config.root` and emits `add`, `addDir`, `change`, `unlink` with Windows backslash paths (e.g., `C:\...\Project\demo\pages.json`).
- **Zero accidental HMR / full-reload side effects**: Vite's `setupWatcherListeners` (`node.js:26324-26364`) forwards watcher events into `handleHMRUpdate` (`node.js:26729-26866`). Because external `.json` and `.log` files are not in `environment.moduleGraph` and do not end with `.html`, `handleHMRUpdate` resolves zero modules and emits **zero** WebSocket messages (`node.js:26841-26853`, empirically confirmed `WS_SENT_BY_VITE: []`).
- **Critical missing-directory gotcha (empirically verified)**:
  - If `piRoot` exists and `piRoot/backups` does **not** exist yet, `server.watcher.add([projectsRoot, backupsRoot])` *does* catch `addDir` when `backups/` is later created and `add` when `backups/operations.log` is written.
  - However, if `piRoot` itself does **not** exist when `server.watcher.add()` is called, chokidar v3 emits **zero** events even after `piRoot/Project/...` and `piRoot/backups/operations.log` are later created.
  - **Recommended pattern**:
    1. Resolve `piRoot`, `projectsRoot = path.join(piRoot, 'Project')`, `backupsRoot = path.join(piRoot, 'backups')`, `operationsLogPath = path.join(backupsRoot, 'operations.log')`.
    2. Maintain a `watchedTargets: Set<string>` guard inside `piBridgePlugin`. At `configureServer`, add `projectsRoot` and `backupsRoot` if `piRoot` exists; if `piRoot` does not exist yet, do not throw — re-check lazily when `/__pi/health` or `/__pi/projects` sees `piRoot` appear and call `server.watcher.add(...)` idempotently.
    3. Watch `backupsRoot` (not `backups/operations.log` directly) so creation/rotation of `operations.log` is captured even if the file is absent at boot, then **strictly filter** events to exact `operationsLogPath` so backup snapshot subdirectories (`backups/<project>/<timestamp>_*/...`) never trigger log reloads.

### Path Filtering & Debouncing for Atomic Transactions
- `RegistryTransaction.commit()` writes temporary staging files named `.{filename}.*.tmp` inside `Project/<projectId>/` and atomically swaps up to 6 JSON files via `os.replace()`, then appends one line to `backups/operations.log` (`C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\transaction_manager.py:975-1029`).
- On Windows, chokidar frequently emits `add` + `change` back-to-back for a single write.
- **Filter rules**:
  - Normalize paths via `path.resolve(filePath)` and compare case-insensitively on Windows (`process.platform === 'win32'`).
  - **Registry events**: Accept only `add | change | unlink` where the relative path under `projectsRoot` has exactly 2 segments (`<projectId>/<filename>`), `<projectId>` passes `PROJECT_ID_PATTERN`, and `<filename>` is in the canonical 6-file set (`project_info.json`, `pages.json`, `components.json`, `functionalities.json`, `stylesheets.json`, `assets.json` — `transaction_manager.py:43-50`). Ignore `*.tmp` and nested dirs.
  - **Operations log events**: Accept only `add | change` matching `operationsLogPath` exactly.
- **Debouncing**:
  - Separate coalescing timers (`watchDebounceMs`, default `180` ms, injectable via `PiBridgePluginOptions` for fast tests):
    - Registry timer accumulates `Set<string>` of affected `projectIds` + `files` and emits a single `server.ws.send('pi:registry-changed', { projectIds, files, timestamp })`.
    - Operations log timer emits `server.ws.send('pi:operations-updated', { timestamp })`.

### Custom Events & Client Subscription
- **Server send**: `server.ws.send(event, payload)` is typed on `NormalizedHotChannel` (`node_modules/vite/dist/node/index.d.ts:1472-1481`, `1902`, `2589`).
- **Client receive**: `tsconfig.json:17` already includes `"vite/client"`. `node_modules/vite/types/hot.d.ts:27-34` provides both `import.meta.hot.on(event, cb)` and `import.meta.hot.off(event, cb)`.
- **Cleanup & fallback**: Always guard with `if (!import.meta.hot) return;` inside a `useEffect`, register `import.meta.hot.on(...)`, and unregister the exact same callback reference via `import.meta.hot.off(...)` in the effect cleanup (prevents duplicate listeners across React 19 StrictMode double-effects and HMR reloads). Also listen to `vite:ws:disconnect` / `vite:ws:connect` to reflect connection status cleanly, keeping manual Refresh functional when HMR WS is unavailable.

### Teardown & Vitest Integration Testing
- **Teardown**: Vite calls `watcher.close()` and `ws.close()` inside `server.close()` (`node.js:26109-26115`), and `makeWatcherCloseFinal` makes `close()` permanent (`node.js:16922-16941`). The plugin must register a cleanup handler on `server.httpServer?.once('close', cleanup)` AND wrap `server.close` (or run cleanup on `watcher.on('close')` / `httpServer` close) to `clearTimeout` both debounce timers and detach watcher listeners via `server.watcher.off(...)` so no timer fires after shutdown or between Vitest tests.
- **Vitest testing**: Existing `server/__tests__/piBridgePlugin.test.ts:25-35` creates Vite servers with `server: { ws: false }`. In Vite 8, `ws: false` returns a stub `WebSocketServer` whose `send` is a `noop` function (`node.js:25833-25849`).
  - **Recommended test strategy**: Keep `ws: false` for fast, port-free watcher tests and attach `vi.spyOn(server.ws, 'send')` with `watchDebounceMs: 40`. Write real files into `tempPiDir/Project/<id>/pages.json`, `.pages.json.abc.tmp`, and `tempPiDir/backups/operations.log`, wait for the spy call, and assert coalesced payloads, `.tmp` filtering, and zero fires after `server.close()`.

---

## 2. ProjectIntelligence Python Scripts & `backups/operations.log`

### `registry_validator.py`
Path: `C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\registry_validator.py`
- **CLI arguments** (`registry_validator.py:669-686`):
  - `project` (positional, required): Registered project ID.
  - `--root <Path>`: Override `ProjectIntelligence` base directory.
  - `--no-unregistered`: Skip disk scan for unregistered files.
  - `--no-imports`: Skip source import scan for undeclared dependencies.
  - `--json`: Print formatted JSON report to stdout.
- **Exit codes** (`registry_validator.py:689-704`):
  - `0`: Validation ran and `report["valid"] === true` (`errors` is empty; `warnings` may be non-empty).
  - `2`: Validation ran and `report["valid"] === false` (`errors.length > 0`). **Stdout STILL contains valid JSON** — must be parsed as a normal 200 validation report, NOT a 500 error.
  - `1`: `tm.RegistryError` (e.g. unknown project ID or missing project dir); prints `ERROR: <message>` to stderr.
- **JSON stdout schema** (`registry_validator.py:56-69`, `609-630`):
  ```json
  {
    "project": "AG-CF.Graph",
    "valid": true,
    "errors": [],
    "warnings": [
      {
        "severity": "WARNING",
        "code": "UNREGISTERED_FILE",
        "category": "filesystem",
        "record_id": "vite.config.ts",
        "message": "Tracked project file 'vite.config.ts' is not registered."
      }
    ]
  }
  ```
- **Complete issue `code` inventory** (`registry_validator.py:82-606`):
  - Errors: `MISSING_REGISTRY_FILE`, `CORRUPTED_JSON`, `INVALID_PROJECT_INFO`, `INVALID_SCHEMA`, `DUPLICATE_IDENTIFIER`, `OUTDATED_PATH` (malformed/non-relative path), `MISSING_SOURCE_FILE` (missing on disk and not marked `file_status: "missing"`), `BROKEN_RELATIONSHIP`, `INVALID_REFERENCE`, `MISSING_DEPENDENCY` (broken/empty `dependencies` ref), `BIDIRECTIONAL_MISMATCH`.
  - Warnings: `MISSING_PROJECT_ROOT`, `OUTDATED_PATH` (missing entry point OR **source file hash mismatch / stale drift** at `registry_validator.py:294-305`), `MISSING_SOURCE_FILE` (empty `file_location` or marked `missing`), `UNREGISTERED_FILE` (`category: "filesystem"`, `record_id: rel_p` at `registry_validator.py:529-535`), `MISSING_DEPENDENCY` (undeclared local import at `registry_validator.py:576-584`).
- **Side effects**: **None** (100% read-only; no backups, no registry writes, no `operations.log` append).

### `project_scanner.py`
Path: `C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py`
- **CLI arguments** (`project_scanner.py:685-721`):
  - `project` (positional, required)
  - `--root <Path>`: Override `ProjectIntelligence` root.
  - Mode (mutually exclusive): `--incremental` (default) | `--full` | `--discover`
  - `--dry-run`: Preview changes without writing.
  - `--exclude-dirs [dirs...]`, `--extensions [exts...]`
  - `--json`: Output JSON report to stdout.
- **Exit codes** (`project_scanner.py:724-742`):
  - `0`: Success (valid JSON on stdout).
  - `1`: `tm.RegistryError` (e.g. missing `root_path` on disk or unknown project; `ERROR: <message>` on stderr).
  - `2`: Argparse CLI error.
- **CRITICAL BEHAVIORAL QUIRK (empirically verified on `AG-CF.Graph`)**:
  - At `project_scanner.py:497`:
    ```python
    if mode == "incremental" and stored_hash and stored_hash == live_hash and rec.get("file_status") == "valid":
        unchanged_count += 1
        continue
    updated_records.append((cat, rec_id, rel_p))
    ```
  - Because `mode == "incremental"` is **False** in `--discover` mode, running `project_scanner.py AG-CF.Graph --discover --json` reports **every registered file** as `modified_files` (17 files, `unchanged_files: 0`) even when all hashes match!
  - By contrast, running `project_scanner.py AG-CF.Graph --incremental --dry-run --json` executes the hash comparison and accurately returned `new_files: []`, `modified_files: []`, `stale_records: []`, `unchanged_files: 17`, `committed: false` with exit code `0`.
  - **Recommendation**: Use `--incremental --dry-run --json` for read-only drift previews (NOT `--discover`), and `--incremental --json` ONLY for explicit user-triggered Sync actions.
- **JSON stdout schema** (`project_scanner.py:516-524`, `618-628`):
  - Tuple elements in `new_files`, `modified_files`, `stale_records` are 3-element JSON arrays: `[category, record_id, relative_path]`.
  - Dry-run / discover: `{ project, mode: "DRY_RUN" | "DISCOVER", new_files, modified_files, stale_records, unchanged_files, committed: false }`.
  - Committed scan (`--incremental` / `--full` without `--dry-run`): adds `updated_registries: Record<string, number>`, `committed_files: string[]`, `committed: true`.
- **Side effects**:
  - `--discover` or `--dry-run`: **None** (`tx.begin()` only reads files into memory at `transaction_manager.py:881-898`, and `scan_project` returns early at `project_scanner.py:515-524` before `tx.commit()`).
  - `--incremental` (without `--dry-run`): If any file changed (`to_write` non-empty), creates a timestamped backup under `backups/<projectId>/<timestamp>_scan_incremental/`, atomically writes modified registry JSONs, and appends a `SCAN_INCREMENTAL` record to `backups/operations.log` (`project_scanner.py:612-617`, `transaction_manager.py:943-1030`). Those writes automatically trigger our watcher's live WS push.

### `backups/operations.log` Exact Format
Path: `C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\backups\operations.log`
Writer/Reader: `transaction_manager.py:737-757`, `1057-1080`
- **Format**: UTF-8 JSON Lines (JSONL), appended chronologically (oldest line first, newest line last).
- **Schema per line** (verified against live 9-line log file):
  ```json
  {
    "timestamp": "2026-12-17T01:21:48Z",
    "project": "AG-CF.Graph",
    "operation": "SCAN_INCREMENTAL",
    "status": "COMMITTED",
    "modified_files": ["project_info.json", "pages.json", "components.json", "functionalities.json", "stylesheets.json", "assets.json"],
    "details": "new=0,updated=2,stale=0"
  }
  ```
- **Observed `operation` values**: `CREATE_PROJECT`, `SCAN_FULL`, `SCAN_INCREMENTAL`, `UPDATE`, `ROLLBACK` (plus other `registry_manager.py` ops like `ADD`, `DELETE`).
- **Observed `status` values**: `COMMITTED`, `ROLLED_BACK`, `FAILED` (`transaction_manager.py:851`, `854`, `1014`, `1026`).
- **Resilience**: Missing file → return `[]`; ignore blank lines and malformed JSON lines (matching `transaction_manager.py:1067-1074`); support `?project=<id>&limit=<n>` query parameters and return newest-first for drawer display.

---

## 3. Safe Zero-Backend Python Execution & Issue-to-Node Mapping

### Safe `execFile` Pattern in `server/piBridgePlugin.ts` (or extracted `server/piScripts.ts`)
1. **No shell injection**: Use `node:child_process` `execFile` with `shell: false`, `windowsHide: true`, argument array only (`[...prefixArgs, scriptPath, projectId, '--root', piRoot, ...fixedFlags]`). Never accept script paths or arbitrary CLI flags from HTTP clients — use a strict server-side allowlist (`registry_validator.py`, `project_scanner.py`).
2. **Strict input & host validation**:
   - Reuse `resolveSafeProjectDir(projectsRoot, rawProjectId)` (`server/piBridgePlugin.ts:55-76`, enforcing `PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/` and `path.relative` containment). Verify the project directory exists (`project_info.json` present) before spawning.
   - Enforce `isLocalhostHost(req.headers.host)` (`server/piBridgePlugin.ts:45-53`) on all new `/__pi/` endpoints.
   - Require `POST` + custom confirmation header (e.g. `X-AG-Action: scan`) for mutating `--incremental` scan to prevent cross-site form/CSRF mutation on localhost. Keep read-only endpoints (`GET /__pi/projects/:id/validate`, `GET /__pi/projects/:id/drift`, `GET /__pi/operations`) strictly side-effect-free.
3. **Windows Python executable resolution**:
   - Verified on host: `python` (`WindowsApps\python.exe`, 3.13.14), `py` (`Launcher\py.exe`, 3.13.5), `python3`.
   - Resolution order:
     1. Injectable `PiBridgePluginOptions.pythonExecutable` (enables deterministic Vitest mocking without spawning real Python if needed) or `process.env.PI_PYTHON`.
     2. Cached probe of candidates: on `win32` try `['python', []]`, `['py', ['-3']]`, `['python3', []]`; on POSIX try `['python3', []]`, `['python', []]`. Validate via `--version` exiting `0` and stdout/stderr matching `/^Python 3\./i` (rejects Windows Store stub aliases).
4. **Encoding, timeouts, buffers, exit-code-2 handling**:
   - Pass `env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }` so Windows CP1252 never corrupts JSON stdout.
   - Set `timeout: 15_000` (validate/dry-run) or `30_000` (incremental sync), `maxBuffer: 4 * 1024 * 1024`.
   - When `execFile` rejects with `err.code === 2` on `registry_validator.py`, parse `err.stdout` as the valid JSON report rather than failing with HTTP 500.
   - Track in-flight mutating scans per `projectId` in a `Set<string>` to return `409 Conflict` if a concurrent incremental scan is already running (avoids Windows file-lock collisions during `os.replace()`).

### Bridge Endpoint Surface (Recommended)
- `GET /__pi/projects/:id/validate` → runs `registry_validator.py <id> --root <piRoot> --json` (read-only) and returns `{ project, valid, errors, warnings, checkedAt }`.
- `GET /__pi/projects/:id/drift` → runs `project_scanner.py <id> --root <piRoot> --incremental --dry-run --json` (read-only) and returns structured `{ project, mode, new_files, modified_files, stale_records, unchanged_files, committed: false, checkedAt }`.
- `POST /__pi/projects/:id/scan` (requires `X-AG-Action: scan` + localhost) → runs `project_scanner.py <id> --root <piRoot> --incremental --json` (mutating, atomic transaction + backup + operations.log).
- `GET /__pi/operations?project=<id>&limit=<n>` → reads `backups/operations.log` (newest-first, default limit `50`, max `200`, filtered by validated `project` if provided).

### Mapping Validator & Scanner Issues to Canonical `GraphNode` IDs
In `src/lib/normalizeGraph.ts:119-123`, every internal `GraphNode.id` equals the canonical record ID (`record.id ?? key`) across `pages`, `components`, `functionalities`, `stylesheets`, and `assets` (external deps use `ext:<pkg>`).

| Source | Raw Item | Canonical `nodeId` | Unified Health Status |
|---|---|---|---|
| Validator `ERROR` | `MISSING_SOURCE_FILE`, `BROKEN_RELATIONSHIP`, `INVALID_REFERENCE`, `MISSING_DEPENDENCY`, `BIDIRECTIONAL_MISMATCH`, `DUPLICATE_IDENTIFIER`, `OUTDATED_PATH` (malformed) with collection `category` | `record_id` (if in `nodeLookup`, else `null`) | `missing` (red `#ef4444`) |
| Validator `WARNING` | `OUTDATED_PATH` (hash mismatch), `MISSING_DEPENDENCY` (undeclared import) | `record_id` (if in `nodeLookup`) | `stale` (amber `#f59e0b`) |
| Validator `WARNING` | `MISSING_SOURCE_FILE` (marked missing / empty location) | `record_id` (if in `nodeLookup`) | `missing` (red `#ef4444`) |
| Validator `WARNING` | `UNREGISTERED_FILE` (`category: "filesystem"`, `record_id: rel_p`) | `null` (file-level, not yet a node) | `unregistered` (queue item only) |
| Validator `ERROR`/`WARNING` | `MISSING_REGISTRY_FILE`, `CORRUPTED_JSON`, `INVALID_PROJECT_INFO`, `MISSING_PROJECT_ROOT`, `INVALID_SCHEMA` (`record_id: "-"`) | `null` (project-level) | Project-level error/warning |
| Scanner (`--incremental --dry-run`) | `stale_records: [cat, id, path]` | `id` (if in `nodeLookup`) | `missing` (red `#ef4444`) |
| Scanner (`--incremental --dry-run`) | `modified_files: [cat, id, path]` | `id` (if in `nodeLookup`) | `stale` (amber `#f59e0b`) |
| Scanner (`--incremental --dry-run`) | `new_files: [cat, id, path]` | `null` (not yet registered) | `unregistered` (queue item only) |
| Graph topology (client pure) | Internal node (`category !== 'external'`) with `inDegree === 0 && outDegree === 0` and not in `projectInfo.entry_points` | `node.id` | `orphan` (slate `#64748b` / warning badge) |
| Default internal node | `fileStatus === 'valid'` with zero errors/warnings/orphan | `node.id` | `valid` (green `#22c55e`) |

Precedence when a single node has multiple signals: `missing` (any error / missing file) > `stale` (hash drift / warning) > `orphan` > `valid`.

---

## 4. Clean Modular Architecture for Phase 3 Lenses, Overlays & Drawers

### Current Codebase Baseline & Constraints
- `src/types/registry.ts` (211 lines): Clean domain types; extend with Phase 3 telemetry types (`ValidationReport`, `ValidationIssue`, `DriftScanReport`, `OperationLogEntry`, `GraphLensMode`) — or place Phase 3 telemetry contracts in `src/types/telemetry.ts` to keep `registry.ts` focused on canonical registry data.
- `src/lib/sigmaRenderers.ts` (274 lines): Pure, non-mutating `reduceNodeAttributes` / `reduceEdgeAttributes` (`sigmaRenderers.ts:98-253`) enforcing `shape: 'circle'` (`sdfCircle()` in `GraphCanvas.tsx:60`).
- `src/App.tsx` (396 lines) & `src/components/CanvasToolbar.tsx` (645 lines): Already near upper size comfort; Phase 3 should extract pure logic into `src/lib/` + `src/hooks/` and keep new UI surfaces in focused components rather than inflating `App.tsx` or `CanvasToolbar.tsx`.
- `.gsd/DESIGN.md`: Strictly circular nodes across all lenses; dark obsidian surfaces (`#090a0c`–`#1a1d24`), `1px` hairlines (`#252832`), `<8%` purple (`#8b5cf6`), muted semantic dots (`#22c55e`, `#f59e0b`, `#ef4444`, `#64748b`), no gradients or glass blur.

### Unified Lens & Non-Mutating Sigma Overlay Contract
Introduce a mutually exclusive active lens on the Graph view:
`type GraphLensMode = 'architecture' | 'blast-radius' | 'css-cascade' | 'health';`

Extend `GraphVisualState` (`src/lib/sigmaRenderers.ts:10-17`) with one generic, optional, non-mutating overlay object:
```ts
export interface GraphLensOverlay {
  /** Overrides circle fill color per nodeId without mutating Graphology attributes. */
  nodeColorOverrides?: ReadonlyMap<string, string>;
  /** Nodes that remain full-contrast; when dimUnmatched is true, others dim to #222630. */
  highlightedNodeIds?: ReadonlySet<string>;
  /** Edges that remain emphasized; optional per-edge color override. */
  highlightedEdgeIds?: ReadonlySet<string>;
  edgeColorOverrides?: ReadonlyMap<string, string>;
  dimUnmatched?: boolean;
}
```
Why this stays simple and ponytail-clean:
- `reduceNodeAttributes` and `reduceEdgeAttributes` remain pure, under ~120 lines each, and enforce `shape: 'circle'` unconditionally.
- Switching between `architecture`, `blast-radius`, `css-cascade`, and `health` simply computes a memoized `GraphLensOverlay` in a pure `src/lib/` function and passes it into `GraphCanvas`, triggering `renderer.scheduleRefresh()` without rebuilding the Graphology graph or resetting camera coordinates.

### (a) Blast Radius & Impact Explorer
- **Pure module**: `src/lib/blastRadius.ts` (reusing the edge direction conventions established in `src/lib/normalizeGraph.ts:165-298` and BFS style of `src/lib/graphQuery.ts:19-88`).
  - `computeBlastRadius(nodes, edges, rootId, options: { direction: 'reverse' | 'forward' | 'both'; maxHops: 1 | 2 | 3 | 'all' })`
  - **Direction semantics**:
    - `reverse` (default — *"what breaks if this node changes?"*): follows incoming edges backwards (`target -> source`, plus undirected `related_stylesheet`).
    - `forward` (*"what does this node depend on?"*): follows outgoing edges (`source -> target`).
    - `both`: combined directed reachability.
  - Returns `{ rootId, direction, maxHops, hopByNode: Map<string, number>, directNodeIds: string[], transitiveNodeIds: string[], impactedEdgeIds: Set<string>, byCategory: Record<NodeCategory, number>, totalImpacted: number, impactRatio: number }`.
- **Visual encoding (circular nodes)**:
  - Root circle: `#8b5cf6` (purple focal beacon).
  - Hop 1 (direct impact): bright amber `#f59e0b` (or crisp category fill) + `#8b5cf6` direct edges (`size: 2`).
  - Hop 2+: muted warm slate/amber tint (`#b45309` or category color) + `#5b4699` muted edges (`size: 1.4`).
  - Non-impacted nodes/edges: dimmed to `#222630` / `#181b22` (`dimUnmatched: true`).
- **UI**: Compact floating `src/components/BlastRadiusPanel.tsx` (top-right or docked inside inspector/toolbar area when `lens === 'blast-radius'`), showing direction toggle (`Reverse` / `Forward` / `Both`), hop depth (`1` / `2` / `3` / `All`), `tabular-nums` direct vs. transitive counts, and clickable node chips grouped by hop. Triggerable directly from `NodeInspector` ("Blast Radius" action button) or the lens bar.

### (b) CSS Cascade Lens
- **Critical real-data finding (`stylesheets.json` & `components.json`)**:
  - In real `ProjectIntelligence/Project/AG-CF.Graph/stylesheets.json:10-11,57-58`, `tokens_css` and `workbench_css` have `components_affected: []` and `pages_affected: []` (global CSS imported from `main.tsx`), yet `tokens_css` lists 26 `css_variables` and `workbench_css` lists 60 `css_selectors` + 16 `css_variables`, while `components.json:30-81` records `css_classes` and `css_variables` on each component!
  - Furthermore, `project_scanner.py:256-259` combines both variable definitions (`--foo:`) and usages (`var(--foo)`) into `stylesheets[].css_variables`, so `tokens_css` and `workbench_css` legitimately share 16 token names.
- **Pure module**: `src/lib/cssCascade.ts`
  - `analyzeCssCascade(graph: NormalizedGraph)` builds:
    1. **Stylesheet profiles**: explicit `components_affected` / `pages_affected` / `related_stylesheets`, PLUS **inferred affected nodes** matched via `comp.css_variables ∩ style.css_variables` or `comp.css_classes ∩ normalizedClassSelectors(style.css_selectors)` (stripping leading `.`). Keeps `explicit` vs `inferred` provenance transparent!
    2. **CSS Variable index**: `{ variable, stylesheets: string[], consumers: string[] }` sorted by usage count.
    3. **Selector index**: `{ selector, stylesheets: string[], matchedComponents: string[] }`.
    4. **Override conflicts**: Combines (i) explicit `potential_overrides` from `stylesheets.json` (`kind: 'explicit_override'`), (ii) duplicate `css_selectors` appearing in ≥2 stylesheets (`kind: 'selector_collision'`), and (iii) multi-stylesheet `css_variables` (`kind: 'shared_variable'`, distinct from collision so token reuse is visible without false alarm).
- **Visual encoding (circular nodes)**:
  - Selected stylesheet(s): `#8b5cf6` (active) / `#f472b6` (`--node-stylesheets`); affected components/pages: full category colors; conflicting stylesheet circles: `#f59e0b`; unrelated circles dimmed to `#222630`.
- **UI**: `src/components/CssCascadePanel.tsx` (active when `lens === 'css-cascade'`): compact search/filter across Variables / Selectors / Overrides tabs, clicking any stylesheet, variable, selector, or conflict immediately drives the `GraphLensOverlay` on the circular canvas and lets users click affected nodes to focus/inspect.

### (c) Health / Drift Overlay + Issues Queue + Live Operations Log Drawer
- **Pure module**: `src/lib/healthOverlay.ts`
  - Merges `normalizedGraph.issues`, latest `ValidationReport | null`, latest `DriftScanReport | null`, and orphan detection into:
    - `nodeHealth: Map<string, NodeHealthSummary>` (`status: 'missing' | 'stale' | 'orphan' | 'valid' | 'virtual'`, `issues: HealthIssueItem[]`).
    - `queue: HealthIssueItem[]` (deduplicated across static + validator + drift scan so a missing file isn't double-counted; sorted by severity `ERROR` → `WARNING` → `INFO`).
    - `counts: { missing, stale, orphan, unregistered, valid, errors, warnings }`.
    - `buildHealthLensOverlay(nodes, nodeHealth)` mapping circular node fills strictly to `.gsd/DESIGN.md` tokens (`#ef4444`, `#f59e0b`, `#64748b`, `#22c55e`).
- **Live sync hook**: `src/hooks/usePiLiveSync.ts`
  - Subscribes to `import.meta.hot.on('pi:registry-changed', ...)` and `import.meta.hot.on('pi:operations-updated', ...)`.
  - On `pi:registry-changed`: silently re-fetches projects list and active project's registries (preserving `selectedNodeId` if still present, `layoutMode`, active lens, and camera position — note `GraphCanvas.tsx:295-301` already preserves camera when `projectChanged === false && layoutChanged === false`!). Marks validation/drift report as potentially stale (or triggers debounced read-only re-validation if Health lens/Issues drawer is open).
  - On `pi:operations-updated`: refreshes `GET /__pi/operations` when the Operations Log drawer is open (or updates unread badge count).
- **Unified Bottom Telemetry Drawer**: `src/components/TelemetryDrawer.tsx` (ponytail simplicity — one collapsible bottom drawer with 2 tabs: `Issues Queue` and `Operations Log`, toggled from the bottom of `SideRail.tsx` per `.gsd/DESIGN.md:68` so drawers never collide over the canvas):
  - **Issues Queue tab**: Filter chips (`All`, `Errors`, `Stale/Drift`, `Orphans`, `Unregistered`), click any node-mapped issue to call `onNavigateNode(issue.nodeId)` (selecting + zooming to the circular node), plus one-click **Validate** (read-only) and **Sync Incremental** (explicit mutating scan with in-flight spinner) buttons.
  - **Operations Log tab**: Live chronological feed (newest-first) from `backups/operations.log` showing `timestamp`, `operation`, `status` dot (`COMMITTED` green, `ROLLED_BACK` amber, `FAILED` red), `project`, `details`, and expandable `modified_files` list, with a project scope toggle (`Active Project` vs `All Projects`).
- **Existing component touchpoints (minimal)**:
  - `src/components/SideRail.tsx`: Add bottom section for Telemetry Drawer toggle (Issues badge + live Operations Log indicator), staying within the `52px` matte rail.
  - `src/components/TopBar.tsx`: Add subtle live-watch status indicator (`Live` / `Manual`), compact Validate action, and make the telemetry `issues` pill clickable to open the Issues Queue tab.
  - `src/components/GraphCanvas.tsx`: Accept optional `lensOverlay: GraphLensOverlay | null` prop and thread it into `visualState` (`GraphCanvas.tsx:169-179`).
  - `src/components/NodeInspector.tsx`: Add a compact `"Blast Radius"` button in the inspector header when an internal node is selected, plus display live node health status badge if Health telemetry is loaded.

---

## 5. Open Risks & Explicit Unknowns

1. **Windows Python environment portability**: Verified `python` (3.13.14) and `py -3` (3.13.5) exist on this host, but target Windows machines using only `py.exe` or a virtualenv may have `python.exe` pointing to the Microsoft Store stub. Probing `--version` and verifying `/^Python 3\./i` mitigates this, though untested against an active Store stub on this machine.
2. **Large-repo validation latency**: On `AG-CF.Graph` (~20 files), `registry_validator.py --json` and `project_scanner.py --incremental --dry-run --json` complete in well under 1 second. On large target repos (thousands of files), `os.walk` + SHA-256 hashing could take several seconds; therefore passive validation/drift scans should be **on-demand or debounced only when Health lens/Issues drawer is active**, never blocking initial graph load or every keystroke.
3. **CSS selector specificity & computed cascade order**: `stylesheets.json` stores flat string arrays (`css_selectors`, `css_variables`, `potential_overrides`) without AST rule order, media-query context, or specificity weights (`project_scanner.py:250-263`). The CSS Cascade Lens can accurately map explicit relations, token/selector links, and duplicate selectors/shared variables, but cannot compute true browser CSS specificity or `!important` precedence without reading raw CSS files (out of scope for registry-driven lens).
4. **Vitest real WebSocket round-trip**: Spying on `server.ws.send` with `ws: false` verifies server-side watcher + debounce + payload emission deterministically without ephemeral WebSocket port issues; client-side `import.meta.hot.on` reception is verified via unit tests mocking a `ViteHotContext` adapter and empirical browser verification in dev mode.
