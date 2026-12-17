# Phase 4 Research — Emergency Rollback, Agent Workflows, `.md`/`.txt` Portability & Python Scanner Gaps

> Discovery & integration audit for `AG-CF.Graph` Phase 4 (`REQ-10`, `REQ-11`, `REQ-12`, `REQ-14`).
> Verified against existing `ProjectIntelligence/scripts/*.py` and `AG-CF.Graph` workspace files.

---

## 1. ProjectIntelligence Python Scanner Audit (Existing vs. Genuine Gaps)

### Existing Capabilities (Do Not Duplicate)
Following `ponytail` principles and the user's requirement to avoid duplicating existing modules or introducing a parallel `scanner/` + `registry/` + `cache/file_hashes.json` layout, Phase 4 extends the existing `C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\` suite:

| Existing Script | Lines | Already Implemented |
|---|---:|---|
| `project_scanner.py` | 745 | Stdlib-only discovery with configurable `exclude_dirs`, normalized forward-slash relative paths, 512 KB read cap, unreadable-file resilience, SHA-256 hashing (`tm.compute_file_hash`), `--incremental` unchanged-file skipping, `--full`, `--discover`, `--dry-run`, JS/TS/Python/HTML/CSS import extraction, basic CSS selector/variable/class extraction, AI-metadata preservation (`description`, `implementation_notes`, `props` descriptions, `architectural_decisions`). |
| `transaction_manager.py` | 1,146 | Canonical 6-file JSON registries (`project_info.json`, `pages.json`, `components.json`, `functionalities.json`, `stylesheets.json`, `assets.json`), bidirectional relationship sync, atomic staging (temp + `fsync` + `os.replace` + post-write JSON verification + rollback on failure), bounded backup snapshots (`backups/<projectId>/<YYYYMMDDTHHMMSSZ>_<label>/`), `backup` / `list-backups` / `rollback` / `logs` CLI, `backups/operations.log` JSONL. |
| `registry_validator.py` | 707 | Read-only checks for missing source files, invalid refs, broken relationships, duplicate IDs (including raw JSON duplicate keys), unregistered files, hash mismatches, bidirectional mismatches, undeclared local imports. |
| `dependency_analyzer.py` | 446 | `direct`, `reverse`, cycle-safe BFS `transitive`, `page-impact`, `component-impact`, `stylesheet-impact`, `functionality-impact`, `asset-usage`. |
| `registry_manager.py` | 1,536 | Progressive L1–L4 `get` / `batch-get`, `search`, `related`, `export` (JSON), `register`, `update`, `rename`, `move-file`, `delete`. |

### 6 Genuine Gaps Addressed in Plan 4.1
1. **Standardized Header Classification (`@type:` / `@description:`)**:
   - `_classify_file()` currently relies solely on directory and filename heuristics.
   - Add top-of-file header parsing for `/* ... */`, `//`, `#`, and `<!-- ... -->` comment blocks with configurable `type_map` in `scanner_config` supporting `Page`, `Component`, `Hook`, `Utility`, `Context`, `Service`, `Middleware`, `Route`, `Controller`, `Model`, `Config`, `Style`, `Other`.
   - Valid headers take precedence (`Hook`/`Utility`/`Context`/`Service`/`Middleware`/`Route`/`Controller`/`Model` → `functionalities` with matching `type` subtype; `Page` → `pages`; `Component` → `components`; `Style` → `stylesheets`; `Config`/`Other` configurable).
   - Never silently invent classifications: always report `missing_headers` and `malformed_headers`; support `--require-headers` strict mode (skips files lacking a valid header), while default mode keeps heuristic fallback for backward compatibility and still reports `missing_headers`.
   - Populate `description` from `@description:` **only** when the existing record's `description` is empty.
2. **Deterministic Processing Order**:
   - Sort pass-1 registration order (`assets` → `stylesheets` → `functionalities` → `components` → `pages`) before pass-2 cross-file import resolution so pages always link against already-registered components, hooks, utilities, and stylesheets.
3. **True Reconciliation (`--reconcile` with `--dry-run` / `--apply`) & Stale Edge Pruning**:
   - `project_scanner.py:558-603` is currently append-only (`existing + feats` and `_wire_detected_edge` only appends).
   - On modified files, `--full`, and `--reconcile`, rebuild auto-detected outgoing edges and auto-extracted `css_classes`, `css_selectors`, `css_variables`, and `external_dependencies` (pruning removed imports and obsolete classes), detect and migrate changed `@type` classifications across categories cleanly, detect deleted/missing records and orphaned/stale relationships, and expose `--reconcile --dry-run` (read-only diff preview) vs `--reconcile --apply` (atomic commit via `RegistryTransaction`, with `--prune-missing` option to remove or mark deleted records without touching source files).
4. **Broken Local Imports & Circular Dependency Detection**:
   - Report local imports (`./`, `../`, `@/`, `~/`) pointing to nonexistent files on disk as `broken_imports`.
   - Add iterative DFS cycle detection `find_circular_dependencies()` in `dependency_analyzer.py` (CLI: `cycles <project>`) and surface circular dependencies in `project_scanner.py` and `registry_validator.py`.
5. **Cross-File CSS Classname Analysis & Dynamic Class Uncertainty**:
   - Extract `css_classes` on `pages` as well as `components` (preserving `css_classes` in `transaction_manager.py:normalize_record`).
   - Detect dynamic `className={...}` / template-literal patterns (`has_dynamic_classes`).
   - Cross-check declared stylesheet `.class` selectors against referenced classes across components and pages to report `declared_classes`, `referenced_classes`, `missing_classes`, `potentially_unused_classes`, and `uncertain_dynamic_files`.
6. **Compact Context Retrieval & Enriched Concise Report**:
   - Add `context <project> <record_id>` command to `dependency_analyzer.py` returning the target record plus direct components, hooks/utilities/functionalities, stylesheets, relevant files, and compact dependency edges ("context retrieval instead of context dumping").
   - Enrich `project_scanner.py` text & `--json` output with `summary` counts (`files`, `dependencies`, `styles`, `headers`, `reconciliation_required`) while preserving all existing top-level JSON keys (`project`, `mode`, `new_files`, `modified_files`, `stale_records`, `unchanged_files`, `committed`).

---

## 2. `transaction_manager.py` Backup & Rollback Contract

- **Storage layout**: `backups/<projectId>/<YYYYMMDDTHHMMSSZ>_<label>/` containing the 6 canonical JSON files (`project_info.json`, `pages.json`, `components.json`, `functionalities.json`, `stylesheets.json`, `assets.json`), bounded to latest 30 snapshots per project (`transaction_manager.py:759-789`).
- **CLI operations**:
  - `python transaction_manager.py list-backups <projectId> --root <piRoot>`
  - `python transaction_manager.py backup <projectId> --label <label> --root <piRoot>`
  - `python transaction_manager.py rollback <projectId> --backup-id <backupId> --root <piRoot>`
- **Security hardening required**:
  - Currently `rollback_from_backup()` constructs `get_backups_root(base_dir) / project_id / chosen` without validating `backup_id` against `/`, `\`, or `..`. Add `validate_backup_id()` matching `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$` in both `transaction_manager.py` and `server/piScripts.ts` / `server/piBridgePlugin.ts`.
  - `POST /__pi/projects/:id/rollback` requires localhost host check, `X-AG-Action: rollback`, `X-AG-Confirm: rollback`, and shares the per-project mutation lock (`409 Conflict` if scan/reconcile/rollback is already running).
- **Logging**: Every rollback appends a `ROLLBACK` entry (`COMMITTED` or `FAILED`) to `backups/operations.log`, which `server/piWatcher.ts` already broadcasts over WebSocket (`pi:registry-changed` + `pi:operations-updated`).

---

## 3. Client-Side Pre-Rollback Diff Strategy

`src/lib/registryDiff.ts` provides a pure TypeScript diff function `computeRegistryDiff(current: ProjectRegistryBundle, snapshot: ProjectRegistryBundle): RegistryDiffSummary`:
- Compares `project_info` changed fields (`name`, `description`, `root_path`, `languages`, `frameworks`, `entry_points`, `updated_at`, etc.).
- Compares each of the 5 collection categories (`pages`, `components`, `functionalities`, `stylesheets`, `assets`) record-by-record by ID:
  - `added`: record IDs present in `snapshot` (will be restored/added on rollback) or missing in `current`.
  - `removed`: record IDs present in `current` but absent in `snapshot` (will be removed on rollback).
  - `modified`: record IDs present in both whose serialized fields differ, capturing `changedFields: string[]`.
- Summarizes total `totalChanges`, per-category counts, and human-readable items for the Backup Inspector and the Rollback Confirmation Modal.

---

## 4. Portable `.md` / `.txt` Registry Schema & Read-Only Import Strategy

### Export Format (`src/lib/registryPortability.ts`)
Both `.md` and `.txt` exports contain two complementary layers:
1. **Human-Readable Structured Sections**:
   - Header metadata (`Project`, `ID`, `Root Path`, `Exported At`, `Description`, `Languages`, `Frameworks`, `Entry Points`).
   - Organized category sections (`Pages`, `Components`, `Functionalities`, `Stylesheets`, `Assets`) listing each record's `ID`, `Name`, `File` / `Files`, `Status`, `Description`, interface summary (`Props`, `Type`, `API Endpoints`, `CSS Classes/Selectors/Variables`), and relationships (`Uses`, `Used By`, `Dependencies`).
2. **Embedded Canonical JSON Block** (lossless round-trip):
   - In `.md`: fenced HTML comment marker `<!-- AG-CF-GRAPH-BUNDLE:v1\n{...}\n-->`
   - In `.txt`: delimited marker block `=== AG-CF-GRAPH-BUNDLE:v1 ===\n{...}\n=== END AG-CF-GRAPH-BUNDLE ===`

### Import Parsing (`parseImportedRegistry`)
- **Exact path (`mode: 'exact'`)**: When the v1 bundle block is present and passes structural validation (`project_info` + 5 collection shapes), restores 100% of records, relationships, hashes, and notes losslessly.
- **Fallback parser (`mode: 'parsed'`)**: For human-authored `.md` or `.txt` files without the embedded block, deterministically parses sections (`# Pages` / `PAGES`, `## RecordID` / `[RecordID]`, `Key: Value` lines) into a valid `ProjectRegistryBundle`, returning non-fatal `warnings: string[]` for inferred fields or missing optional metadata.
- Throws a descriptive error if the input is empty or yields zero recognizable project/record sections.

### Read-Only Imported Snapshot Viewer Mode
- Importing a `.md` or `.txt` registry switches `AG-CF.Graph` into a strictly read-only **Imported Snapshot** state (`importedSnapshot !== null`).
- Zero disk writes occur (`Golden Rule #1` & `SPEC Non-Goal #3` preserved).
- `TopBar` renders a crisp snapshot badge + **Exit Snapshot** button and disables mutating live-project triggers (`Validate`, `Refresh`) while viewing the snapshot; `BackupRollbackView` and `TelemetryDrawer` scan/rollback actions are guarded against snapshot mode so users never accidentally mutate the wrong project.

---

## 5. Agent Quick Actions (`src/lib/agentContext.ts`)

1. **`buildBatchGetCommand(node, graph, piRoot?)`**:
   - Generates a ready-to-run `python "<PI_SCRIPTS>/registry_manager.py" batch-get <projectId> all <cat>:<id> ... --level 2` command covering the selected node and its 1-hop internal neighbors (skipping virtual `external` nodes).
2. **`buildCompactContextMarkdown(node, graph, health?)`**:
   - Produces a token-efficient Markdown snippet (`ID`, `Category`, `File(s)`, `Status`, `Description`, `Interface`, `Direct Incoming/Outgoing`, `Diagnostics`) — context retrieval instead of context dumping.
3. **`buildIdeFileUri(rootPath, relPath, scheme = 'vscode')`**:
   - Validates `rootPath` is non-empty and `relPath` has no `..` traversal or absolute drive escape.
   - Normalizes Windows backslashes to forward slashes (`C:/Users/...` → `vscode://file/C:/Users/.../src/App.tsx`). Returns `null` when unsafe or missing so the UI disables **Open in IDE** cleanly.
