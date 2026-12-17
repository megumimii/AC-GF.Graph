---
phase: 3
plan: 1
completed_at: 2026-12-17T01:47:30Z
duration_minutes: 5
---

# Summary: Plan 3.1 — Telemetry Contracts, Real-Time Vite Watcher & Safe Python Script Bridge

## Results
- 3 tasks completed atomically with per-task commits
- All TypeScript checks and Vitest integration/unit suites passed (6 test files, 37 tests)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Create Telemetry Types & Modular Vite ProjectIntelligence Watcher | `3aec960` | ✅ |
| 2 | Create Safe Python CLI Runner, Operations Log Reader & Bridge Endpoints | `9b8323a` | ✅ |
| 3 | Add Integration Tests for Vite Watcher, Operations Log & Python Bridge Endpoints | `6ee0dcf` | ✅ |

## Deviations Applied
None — executed as planned.

## Files Changed
- `src/types/telemetry.ts` — Defined shared Phase 3 contracts (`ValidationIssue`, `ValidationReport`, `DriftTuple`, `DriftScanReport`, `OperationLogEntry`, `PiRegistryChangedPayload`, `PiOperationsUpdatedPayload`, `GraphLensMode`, `GraphLensOverlay`, `NodeHealthStatus`, `HealthIssueSeverity`, `HealthIssueSource`, `HealthIssueItem`, `NodeHealthSummary`).
- `server/piWatcher.ts` — Implemented `setupPiWatcher()` over `ProjectIntelligence/Project/` and `ProjectIntelligence/backups/`, enforcing `PROJECT_ID_PATTERN` + 2-segment canonical 6-file filtering, exact `operations.log` matching (ignoring `*.tmp` staging files and snapshot subdirectories), Windows case-insensitive path comparison, lazy `ensureWatching()` attachment, separate debounced `pi:registry-changed` and `pi:operations-updated` emissions over `server.ws`, and idempotent timer/listener disposal on server/watcher close.
- `server/piScripts.ts` — Implemented Windows-safe Python 3 probing (`resolvePythonCommand`, rejecting Store stub aliases and caching per override key), strict script allowlisting (`registry_validator.py`, `project_scanner.py`), `execFile` execution with `shell: false`, `windowsHide: true`, `PYTHONUTF8=1`, exit-code-2 JSON recovery for `runValidation`, `--incremental --dry-run --json` for `runDriftScan`, per-project `409` lock for `runIncrementalScan`, and newest-first JSONL parsing in `readOperationsLog`.
- `server/piBridgePlugin.ts` — Integrated `setupPiWatcher` (startup + lazy attachment in `/__pi/health` and `/__pi/projects`, and disposal in `/__pi/shutdown`) and added localhost-guarded routes `/__pi/operations`, `/__pi/projects/:id/validate`, `/__pi/projects/:id/drift`, and `POST /__pi/projects/:id/scan` (requiring `X-AG-Action: scan`).
- `server/__tests__/piLiveAndScripts.test.ts` — Added 9 integration tests verifying watcher coalescing, `.tmp`/snapshot ignoring, `operations.log` updates, lazy watch attachment, timer/listener cleanup after `server.close()`, `/__pi/operations` parsing/filtering/validation, `/validate` exit codes `0` & `2`, `/drift` flags, `/scan` `405`/`403`/`409` lock & release, Windows Store stub fallback in `resolvePythonCommand`, and real `execFile` execution of `registry_validator.py` against an isolated temp `piRoot`.

## Verification
- `npx tsc --noEmit`: ✅ Exited 0
- `npx tsc --ignoreConfig --noEmit ... server/__tests__/piLiveAndScripts.test.ts`: ✅ Exited 0
- `npx vitest run`: ✅ Passed (`6` test files, `37` tests passed, including all `9` tests in `server/__tests__/piLiveAndScripts.test.ts` and all `5` existing tests in `server/__tests__/piBridgePlugin.test.ts`)

## Deferred
- Vite 8 logged an informational warning about extensionless imports (`./server/piBridgePlugin` in `vite.config.ts`, `./piScripts` and `./piWatcher` in `server/piBridgePlugin.ts`) under `configLoader: 'native'`; left consistent with existing `vite.config.ts` and `tsconfig.json` (`allowImportingTsExtensions` not enabled).
- Updating `update-logs.md` and `ProjectIntelligence` registries is deferred to phase-level wrap-up outside single-plan scope.
