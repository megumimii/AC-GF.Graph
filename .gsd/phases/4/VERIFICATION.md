---
phase: 4
verified: 2026-12-17T11:34:00+08:00
status: passed
score: 16/16 must-haves verified
is_re_verification: false
---

# Phase 4 Verification

> **Goal**: Emergency Rollback (Client-Side Diff + CLI Restore), Agent Workflows, `.md`/`.txt` Import/Export & Python Scanner Gaps (`REQ-10`, `REQ-11`, `REQ-12`, `REQ-14`, plus `REQ-01` rollback triggers & `REQ-13` `.gsd/DESIGN.md` compliance)
> **Scope**: Independent verification across Plans `4.1`–`4.5` using Python stdlib `unittest`, `ProjectIntelligence` CLI checks (`registry_validator.py`, `dependency_analyzer.py`, `project_scanner.py`), TypeScript `tsc --noEmit`, Vite production build, full Vitest suite, static anti-pattern/CSS scans, and live Vite + Headless Chrome CDP integration tests (read-only against `AG-CF.Graph` and mutating E2E against an isolated temp `PI_DATA_DIR`).

## Must-Haves

### Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | `transaction_manager.py` validates `backup_id` against path traversal, preserves `css_classes` on `pages` in `normalize_record`, and continues atomic staging + backup/rollback cleanly | ✓ VERIFIED | `C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\transaction_manager.py:54,247-258,375,839-855` implements `BACKUP_ID_PATTERN`, `validate_backup_id()` (called at start of `rollback_from_backup()` with `relative_to` check), `pages.css_classes` preservation, and `DEFAULT_SCANNER_CONFIG["type_map"]` (`145-159`). `test_12_fault_injected_rollback_and_backup_id_validation` passed (`tx._fault_after_files = 1` + traversal rejections). |
| 2 | `dependency_analyzer.py` exposes `find_circular_dependencies()` (CLI: `cycles <project>`) and `build_context_bundle()` (CLI: `context <project> <record_id>`) returning targeted node + direct dependencies, stylesheets, relevant files, and compact edges | ✓ VERIFIED | `dependency_analyzer.py:341-455,514-564` implements iterative DFS `find_circular_dependencies()` and `build_context_bundle()`. `test_08` & `test_11` passed, and live CLI runs `dependency_analyzer.py cycles AG-CF.Graph --json` (`cycle_count: 0`) and `dependency_analyzer.py context AG-CF.Graph NodeInspector --json` exited `0`. |
| 3 | `project_scanner.py` parses `@type`/`@description` headers (`--require-headers`), registers `assets -> stylesheets -> functionalities -> components -> pages` deterministically, detects broken local imports & circular dependencies, cross-checks CSS classes with dynamic uncertainty, and supports `--reconcile` (`--dry-run` / `--apply` / `--prune-missing`) | ✓ VERIFIED | `project_scanner.py:34-40,201-362,469-488,785-851,854-1367` implements `_parse_file_header`, `CATEGORY_ORDER`, `_check_broken_local_import`, `_compute_css_analysis`, `_migrate_record_category`, and `--reconcile` modes; `registry_validator.py:596-640` emits `BROKEN_IMPORT` & `CIRCULAR_DEPENDENCY` warnings. Verified via `test_01`–`test_10`, `project_scanner.py --help`, and `project_scanner.py AG-CF.Graph --reconcile --dry-run --json`. |
| 4 | All 12 Python scanner, reconciliation, CSS, cycle, context, and fault-injected rollback scenarios pass in `tests/test_project_scanner.py`, zero duplicate `scanner/` or `registry/` dirs exist, and `AG-CF.Graph` passes `registry_validator.py` | ✓ VERIFIED | `python -m unittest discover -s "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\tests" -v` passed `12/12` (`2.868s`, exit `0`). `ProjectIntelligence` root contains only `backups`, `Project`, `scripts`, `tests`. `registry_validator.py AG-CF.Graph --json` returned `valid: true, errors: []` (exit `0`). `SKILL.md` (`194-214`) and `update-logs.md` (`15-21`) updated. |
| 5 | `server/piScripts.ts` allowlists `transaction_manager.py`, validates `backupId` strictly against traversal, and prevents concurrent mutations via a per-project lock (`409`) | ✓ VERIFIED | `server/piScripts.ts:16-26,362-449,608-793` adds `'transaction_manager.py'` to `ALLOWED_PI_SCRIPTS`, `validateBackupId()` / `resolveSafeBackupDir()`, `sanitizeBackupLabel()`, and `withProjectMutationLock()` (`409`) shared across scan, backup, rollback, and reconcile apply. |
| 6 | `server/piBridgePlugin.ts` serves `GET /backups`, `GET /backups/:backupId`, `POST /backups`, `POST /rollback` (`X-AG-Action: rollback` + `X-AG-Confirm: rollback`), `GET /reconcile`, and `POST /reconcile` strictly on localhost | ✓ VERIFIED | `server/piBridgePlugin.ts:155-253,385-588` extracts `loadProjectBundleFromDir`, caps JSON bodies at 16 KB (`400`), enforces `isLocalhostHost` (`403`), required headers (`403`), `validateBackupId` (`400`), missing project/backup (`404`), and shared `activeMutations` lock (`409`). `src/lib/piClient.ts:87-160` exposes typed wrappers for all 6 routes. |
| 7 | `src/lib/registryDiff.ts` computes accurate client-side pre-rollback diffs across `project_info` and all 5 collection categories (`added`, `removed`, `modified` + `changedFields`) | ✓ VERIFIED | `src/lib/registryDiff.ts:1-157` implements key-order-independent `computeRegistryDiff` returning `projectInfoChangedFields`, per-category counts/entries, and deterministic totals (`totalChanges`). `src/lib/__tests__/registryDiff.test.ts` passed `3/3`. |
| 8 | Vitest unit and integration tests verify both happy paths and security rejections (`400`, `403`, `404`, `409`) | ✓ VERIFIED | `server/__tests__/piBackupsAndReconcile.test.ts` (`5/5` specs, `2901ms`) verified `400` traversal (`..%2Fsecret`, `../secret`, malformed JSON), `403` missing headers & non-localhost `Host`, `404` missing backup/project, `405` bad method, `409` concurrent lock, `--prune-missing`, and real `transaction_manager.py` backup + rollback execution. |
| 9 | `src/lib/agentContext.ts` generates compact Level 1–2 Markdown context snippets, valid `registry_manager.py batch-get` commands (excluding `external` nodes), and safe `vscode://file/` URIs rejecting traversal or missing `root_path` | ✓ VERIFIED | `src/lib/agentContext.ts:1-280` reuses `projectNodeInspector()` and implements `buildBatchGetCommand`, `buildCompactContextMarkdown`, and `buildIdeFileUri`. `src/lib/__tests__/agentContext.test.ts` (`7/7`) passed; live Chrome Test A confirmed clipboard output and `vscode://file/...` / disabled `external` behavior. |
| 10 | `src/lib/registryPortability.ts` exports canonical bundles to `.md` and `.txt` with embedded v1 blocks for lossless round-trip import, plus deterministic fallback parsing (`exact` \| `parsed`, `warnings`) rejecting invalid inputs | ✓ VERIFIED | `src/lib/registryPortability.ts:1-1149` implements `exportRegistryToMarkdown`, `exportRegistryToText`, and `parseImportedRegistry` (`exact` + `parsed` fallback). `src/lib/__tests__/registryPortability.test.ts` (`7/7`) and `phase4Integration.test.ts` round-trip specs passed. |
| 11 | `BackupRollbackView` displays newest-first snapshots, creates named backups, shows live pre-rollback `RegistryDiffSummary`, gates rollback behind confirmation modal, and exposes Reconcile Dry-Run / Apply controls | ✓ VERIFIED | `src/components/BackupRollbackView.tsx:1-689` verified in live Chrome Test A (`12` snapshots on `AG-CF.Graph`, `Dry-Run Preview` metrics, `Confirm Emergency Rollback` modal) and Test B (created `*_baseline_e2e`, `Apply Reconcile` committed `4 nodes`, pre-diff `["2","+0","-1","~0"]`, modal `Confirm Rollback` restored `3 nodes` and `0` diff). |
| 12 | `PortabilityView` supports `.md`/`.txt` preview/download/copy and `.md`/`.txt` file upload or paste import showing record counts, parse mode, warnings, and Read-Only graph inspection | ✓ VERIFIED | `src/components/PortabilityView.tsx:1-341` verified in live Chrome Test A (`.md` export `54,892` chars with `AG-CF-GRAPH-BUNDLE:v1`, `.txt` export toggle, pasted Markdown `Parse Preview` with `parsed` badge + warnings + counts, `Inspect in Graph (Read-Only)` switching to 2-node snapshot graph). |
| 13 | `NodeInspector` adds `Copy Context`, `Copy batch-get`, and safe `Open in IDE` quick actions; `TelemetryDrawer` adds `Reconcile…` shortcut; Phase 4 UI follows `.gsd/DESIGN.md` | ✓ VERIFIED | `NodeInspector.tsx:458-510`, `TelemetryDrawer.tsx:254-264`, and `workbench.css:2203-2888` implemented cleanly; anti-pattern scan found `0` TODO/FIXME/console.log/blur/Phase-4 gradients; live Chrome Test A verified `rgb(9, 10, 12)` canvas, `rgb(20, 22, 27)` modal, clipboard copy, and `vscode://file/...` link. |
| 14 | `SideRail` switches across `graph`, `overview`, `backups`, and `portability`; `TopBar` shows Read-Only Imported Snapshot banner with `Exit Snapshot` and disables `Validate`/`Refresh`/selector | ✓ VERIFIED | `SideRail.tsx:3,38-136` and `TopBar.tsx:65-98,144,160` verified in live Chrome Test A (`Read-Only Imported Demo Snapshot`, `selectDisabled: true`, `validateDisabled: true`, `refreshDisabled: true`, `Exit Snapshot` restoring `AG-CF.Graph`). |
| 15 | `App.tsx` wires backups, snapshot loading, backup creation, rollback + graph refresh, reconcile dry-run/apply, imported snapshot mode (with WS watcher guards), and `NodeInspector` `projectRootPath`/`piRoot` props | ✓ VERIFIED | `src/App.tsx:511-796,1178-1205,1336-1527` verified by `phase4Integration.test.ts` (`3/3`) and live Chrome Tests A & B (`ROLLBACK` + `SCAN_RECONCILE` recorded in `Operations Log`, clean `Shutdown` to `"AG-CF.Graph Stopped"`). |
| 16 | Full verification passes: `npm run typecheck`, `npm test`, `npm run build`, Python `unittest` suite, `AG-CF.Graph` registry validation, and `update-logs.md` updated | ✓ VERIFIED | `npm run typecheck` (`0`), `npm test` (`15/15` files, `80/80` tests, `5.41s`), `npm run build` (`61` modules, `371ms`), Python `unittest` (`12/12`), `registry_validator.py AG-CF.Graph --json` (`valid: true, errors: []`), and `update-logs.md:91-97` all verified. |

### Artifacts (3-Level Check: Exists, Substantive, Wired)

| Path | Exists | Substantive | Wired | Notes |
|------|--------|-------------|-------|-------|
| `ProjectIntelligence/scripts/transaction_manager.py` | ✓ | ✓ | ✓ | 1,186 lines; `validate_backup_id`, `pages.css_classes`, `type_map` defaults, atomic rollback |
| `ProjectIntelligence/scripts/dependency_analyzer.py` | ✓ | ✓ | ✓ | 590 lines; `find_circular_dependencies`, `build_context_bundle`, `cycles` & `context` CLIs |
| `ProjectIntelligence/scripts/registry_validator.py` | ✓ | ✓ | ✓ | 766 lines; `BROKEN_IMPORT` & `CIRCULAR_DEPENDENCY` warnings, `check_cycles` toggle |
| `ProjectIntelligence/scripts/project_scanner.py` | ✓ | ✓ | ✓ | 1,535 lines; header parser, `CATEGORY_ORDER`, CSS cross-check, broken imports, `--reconcile` |
| `ProjectIntelligence/tests/test_project_scanner.py` | ✓ | ✓ | ✓ | 469 lines; 12 passing stdlib `unittest` cases |
| `src/types/telemetry.ts` | ✓ | ✓ | ✓ | 167 lines; Phase 4 backup, rollback, reconcile, and diff summary types |
| `server/piScripts.ts` | ✓ | ✓ | ✓ | 861 lines; allowlists `transaction_manager.py`, `validateBackupId`, `withProjectMutationLock`, backup/rollback/reconcile runners |
| `server/piBridgePlugin.ts` | ✓ | ✓ | ✓ | 642 lines; localhost-guarded `/backups`, `/backups/:backupId`, `/rollback`, `/reconcile` routes + 16 KB body cap |
| `src/lib/piClient.ts` | ✓ | ✓ | ✓ | 191 lines; typed fetch wrappers for all 6 Phase 4 endpoints |
| `src/lib/registryDiff.ts` | ✓ | ✓ | ✓ | 157 lines; key-order-independent client-side `computeRegistryDiff` across all 6 registries |
| `src/lib/agentContext.ts` | ✓ | ✓ | ✓ | 280 lines; `buildBatchGetCommand`, `buildCompactContextMarkdown`, `buildIdeFileUri` reusing `projectNodeInspector` |
| `src/lib/registryPortability.ts` | ✓ | ✓ | ✓ | 1,149 lines; lossless `.md`/`.txt` v1 export/import + deterministic structured fallback parser |
| `src/components/BackupRollbackView.tsx` | ✓ | ✓ | ✓ | 689 lines; snapshot list, create backup, live diff preview, confirmation modal, reconcile controls |
| `src/components/PortabilityView.tsx` | ✓ | ✓ | ✓ | 341 lines; `.md`/`.txt` export preview/download/copy + file/paste import & Read-Only graph launch |
| `src/components/NodeInspector.tsx` | ✓ | ✓ | ✓ | 722 lines; `Copy Context`, `Copy batch-get`, and `Open in IDE` quick-action bar |
| `src/components/TelemetryDrawer.tsx` | ✓ | ✓ | ✓ | 489 lines; `Reconcile…` shortcut button on Issues Queue tab |
| `src/components/SideRail.tsx` | ✓ | ✓ | ✓ | 215 lines; `graph`, `overview`, `backups`, `portability` view switchers |
| `src/components/TopBar.tsx` | ✓ | ✓ | ✓ | 223 lines; Read-Only Imported Snapshot indicator, `Exit Snapshot`, disabled live mutators |
| `src/App.tsx` | ✓ | ✓ | ✓ | 1,534 lines; Phase 4 async workflows, sequence-ref guards, snapshot isolation, WS guards |
| `src/styles/workbench.css` | ✓ | ✓ | ✓ | 2,888 lines; Phase 4 obsidian subview, diff, reconcile, modal, and portability styles |
| `src/lib/__tests__/registryDiff.test.ts` | ✓ | ✓ | ✓ | 228 lines; 3 passing unit tests |
| `src/lib/__tests__/agentContext.test.ts` | ✓ | ✓ | ✓ | 251 lines; 7 passing unit tests |
| `src/lib/__tests__/registryPortability.test.ts` | ✓ | ✓ | ✓ | 291 lines; 7 passing unit tests |
| `server/__tests__/piBackupsAndReconcile.test.ts` | ✓ | ✓ | ✓ | 741 lines; 5 passing bridge & real `transaction_manager.py` integration tests |
| `src/lib/__tests__/phase4Integration.test.ts` | ✓ | ✓ | ✓ | 470 lines; 3 passing end-to-end integration tests |

### Key Links (Wiring)

| From | To | Via | Status |
|------|----|-----|--------|
| `project_scanner.py` | `dependency_analyzer.py` & `transaction_manager.py` | `find_circular_dependencies()` & `RegistryTransaction` on `--reconcile --apply` | ✓ WIRED |
| `server/piBridgePlugin.ts` | `server/piScripts.ts` | `listProjectBackups`, `createProjectBackup`, `runProjectRollback`, `runReconcileDryRun`, `runReconcileApply` | ✓ WIRED |
| `src/components/BackupRollbackView.tsx` | `src/lib/registryDiff.ts` & `src/App.tsx` | `computeRegistryDiff(currentBundle, selectedSnapshotBundle)` + backup/rollback/reconcile handlers | ✓ WIRED |
| `src/components/PortabilityView.tsx` | `src/lib/registryPortability.ts` & `src/App.tsx` | `exportRegistryToMarkdown`/`Text`, `parseImportedRegistry`, `onImportSnapshot` -> `normalizeProjectRegistries` | ✓ WIRED |
| `src/components/NodeInspector.tsx` | `src/lib/agentContext.ts` & `src/App.tsx` | `buildCompactContextMarkdown`, `buildBatchGetCommand`, `buildIdeFileUri` with `projectRootPath` & `piRoot` | ✓ WIRED |
| `src/App.tsx` (`Rollback` / `Reconcile Apply`) | `silentRefreshWorkspace` & `runValidationAndDrift` | Live graph, health overlay, snapshots, and `Operations Log` stay synchronized | ✓ WIRED |

## Requirements Coverage

| Requirement | Status | Notes |
|-------------|--------|-------|
| `REQ-10` | ✓ SATISFIED | `Copy Context`, `Copy batch-get` (excluding `external:`), and traversal-safe `Open in IDE` (`vscode://file/...`) verified in unit tests, integration tests, and live Chrome. |
| `REQ-11` | ✓ SATISFIED | Snapshot listing, named backup creation, client-side pre-rollback diff summary, confirmation modal, and atomic `transaction_manager.py rollback` verified end-to-end. |
| `REQ-12` | ✓ SATISFIED | Lossless `.md`/`.txt` export (`v1` bundle block) and dual-mode (`exact`/`parsed`) import into strictly Read-Only Imported Snapshot viewer verified end-to-end. |
| `REQ-14` | ✓ SATISFIED | Header classification (`--require-headers`), deterministic registration order, stale edge/CSS pruning, `--reconcile --dry-run`/`--apply`/`--prune-missing`, broken imports, circular dependency detection, cross-file CSS analysis, and compact `context` query verified via 12/12 Python tests + live UI. |
| `REQ-01` (Rollback triggers) & `REQ-13` (Phase 4 UI) | ✓ SATISFIED | Localhost-guarded bridge routes (`400`/`403`/`404`/`409`) and `.gsd/DESIGN.md` matte obsidian surfaces + circular nodes verified empirically. |

## Empirical Command & Browser Output Summary

- `python -m unittest discover -s "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\tests" -v` → Exit code `0` (`Ran 12 tests in 2.868s — OK`).
- `python "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\registry_validator.py" AG-CF.Graph --json` → Exit code `0` (`"valid": true`, `"errors": []`, `16` `UNREGISTERED_FILE` warnings for `vite.config.ts` and `__tests__`).
- `python "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\dependency_analyzer.py" context AG-CF.Graph NodeInspector --json` → Exit code `0` (returned targeted subgraph with 6 `relevant_files` and 11 `edges`).
- `python "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\dependency_analyzer.py" cycles AG-CF.Graph --json` → Exit code `0` (`"cycle_count": 0`).
- `npm run typecheck` (`tsc --noEmit`) → Exit code `0`.
- `npm test` (`vitest run`) → Exit code `0` (`Test Files 15 passed (15)`, `Tests 80 passed (80)` in `5.41s`):
  - Phase 4 suites: `registryDiff.test.ts` (`3/3`), `agentContext.test.ts` (`7/7`), `registryPortability.test.ts` (`7/7`), `phase4Integration.test.ts` (`3/3`), `piBackupsAndReconcile.test.ts` (`5/5`), plus all 10 Phase 1–3 suites (`55/55`, including the 2,500-node / 5,000-edge scale benchmark in `732ms`).
- `npm run build` (`tsc --noEmit && vite build`) → Exit code `0` (`61 modules transformed`, `dist/index.html` `0.50 kB`, `dist/assets/index-DK5Jv0Ps.css` `45.13 kB`, `dist/assets/index-BKMAPrYH.js` `821.56 kB` in `371ms`).
- Anti-pattern scan across non-test `src/` and `server/` files → `0` `TODO`/`FIXME`/`XXX`/`HACK`/`coming soon`/`lorem ipsum`/`console.log`/`backdrop-filter` matches (`CanvasToolbar.tsx` `.blur()` DOM calls and Phase 3 `ProjectOverview.tsx` header fade mask only); Sigma renderers keep `shape: 'circle'` across all reducer branches.
- **Live Browser Test A** (Headless Chrome `1440x900` on `http://127.0.0.1:5183` against real `AG-CF.Graph`, read-only):
  - `NodeInspector`: `Copy Context` copied `# NodeInspector (components:NodeInspector)` with `## Direct Incoming`; `Copy batch-get` copied valid `registry_manager.py batch-get AG-CF.Graph all ... --level 2` (excluding `external:`); `Open in IDE` rendered `vscode://file/C:/Users/Isaac/Downloads/AG-CF.Graph/src/components/NodeInspector.tsx`; selecting `ext:react` disabled `Open in IDE`.
  - `PortabilityView`: `.md` export (`54,892` chars with `<!-- AG-CF-GRAPH-BUNDLE:v1`) and `.txt` toggle (`=== PROJECT ===` + `=== AG-CF-GRAPH-BUNDLE:v1 ===`) verified; pasted hand-authored `.md` parsed with `parsed` badge + 2 warnings -> `Inspect in Graph (Read-Only)` switched to 2-node snapshot graph with `TopBar` `Read-Only` pill, `Exit Snapshot`, and disabled `select`, `Validate`, and `Refresh` -> `Exit Snapshot` restored `AG-CF.Graph`.
  - `BackupRollbackView`: `12` real snapshots listed, `Preview Reconcile (Dry-Run)` returned live `project_scanner.py --reconcile --dry-run --json` counts, `Restore Snapshot…` opened `Confirm Emergency Rollback` modal (`rgb(9, 10, 12)` canvas, `rgb(20, 22, 27)` modal), `consoleErrors: []`, `exceptions: []`, `httpErrors: []`.
- **Live Browser Test B** (Headless Chrome `1440x900` on `http://127.0.0.1:5184` with isolated `PI_DATA_DIR`):
  - `Create Backup` (`baseline_e2e`) -> added `AlertBox.tsx` with broken import `./MissingHelper` -> `Preview Reconcile (Dry-Run)` reported `broken_imports: 1` -> `Apply Reconcile` committed `4 nodes` (`Committed`) -> selecting `baseline_e2e` displayed pre-rollback diff `["2", "+0", "-1", "~0"]` -> modal `Confirm Rollback` executed real `transaction_manager.py rollback` restoring `3 nodes` and `0` diff -> `Operations Log` recorded `COMMITTED` `ROLLBACK` (`6 modified files`) & `SCAN_RECONCILE` -> `Shutdown` -> `Confirm Exit` displayed `"AG-CF.Graph Stopped"`.

## Anti-Patterns & Observations (Non-Blocking for Phase 4; Recommended for Phase 5 Polish)

1. **`project_scanner.py` 200-selector cap (`project_scanner.py:466`)**: `_extract_css_selectors()` truncates extracted stylesheet selectors via `[:200]`. Because `src/styles/workbench.css` now has `274` unique selectors, `project_scanner.py AG-CF.Graph --reconcile --dry-run --json` omits `74` Phase 3/4 `.ag-*` selectors (`.ag-subview`, `.ag-modal`, `.ag-backup-row`, `.ag-portability-grid`, `.ag-reconcile-panel`, etc.) from `declared_classes` and reports them under `css_analysis.missing_classes`. Raising or removing the `[:200]` truncation for stylesheet parsing/cross-check will make `css_analysis` exact on `AG-CF.Graph`.
2. **8 minor reconciliation diffs on `AG-CF.Graph` registry**: While `registry_validator.py AG-CF.Graph --json` passes with `0` errors, Plan 4.5 ran `--incremental` instead of `--reconcile --apply`, so `project_scanner.py AG-CF.Graph --reconcile --dry-run --json` still shows `reconciliation_required: true` for `pages/index` (missing `css_classes: []`), `components/LensBar` & `ProjectOverview` (legacy Phase 3 `css_classes` retained when hash stayed equal), `CanvasToolbar` & `tokens_css` variable ordering, and 3 `functionalities` `components_using_it` orderings. Running `--reconcile --apply` after fixing observation #1 will clean those up cleanly.
3. **`LensBar` Health buttons in Read-Only Imported Snapshot mode (`src/App.tsx:1383-1401`)**: `App.tsx` guards `onValidate` and `onIncrementalScan` with `if (!isSnapshotMode && selectedProjectId)` so clicks are safe no-ops during snapshot inspection, and `TopBar` + `TelemetryDrawer` visibly disable their action buttons, but `LensBar` lacks an `isSnapshotReadOnly` prop to visually disable its Health `Validate`/`Sync Incremental` controls.
