---
phase: 3
plan: 1
wave: 1
depends_on: []
gap_closure: false
files_modified:
  - src/types/telemetry.ts
  - server/piWatcher.ts
  - server/piScripts.ts
  - server/piBridgePlugin.ts
  - server/__tests__/piLiveAndScripts.test.ts
autonomous: true

must_haves:
  truths:
    - "Vite server.watcher monitors ProjectIntelligence/Project/<projectId>/<canonical>.json and backups/operations.log (including lazy attachment when piRoot appears later), ignores *.tmp staging files and snapshot subdirectories, debounces bursts, and emits pi:registry-changed and pi:operations-updated over server.ws"
    - "GET /__pi/projects/:id/validate runs registry_validator.py --json safely (returning HTTP 200 for both exit code 0 and exit code 2 valid JSON reports), GET /__pi/projects/:id/drift runs project_scanner.py --incremental --dry-run --json read-only, POST /__pi/projects/:id/scan runs project_scanner.py --incremental --json behind localhost + X-AG-Action: scan + 409 lock, and GET /__pi/operations returns newest-first JSONL entries"
    - "All path validation, host checks, Windows Python probing, timer/watcher cleanup on server close, and edge cases pass deterministic Vitest integration tests"
  artifacts:
    - "src/types/telemetry.ts defining Phase 3 telemetry, validation, drift, operations log, and GraphLensOverlay types"
    - "server/piWatcher.ts and server/piScripts.ts modularizing Vite watching and safe Python CLI delegation"
    - "Updated server/piBridgePlugin.ts and passing server/__tests__/piLiveAndScripts.test.ts"
  key_links:
    - "server/piBridgePlugin.ts calls setupPiWatcher() from server/piWatcher.ts and runValidator/runDriftScan/runIncrementalScan/readOperationsLog from server/piScripts.ts"
    - "server/piWatcher.ts filters events to the 6 canonical JSON files and exact backups/operations.log path before calling server.ws.send"
---

# Plan 3.1: Telemetry Contracts, Real-Time Vite Watcher & Safe Python Script Bridge

## Objective
Define the shared Phase 3 TypeScript telemetry/lens contracts (`src/types/telemetry.ts`), implement Vite's continuous `ProjectIntelligence` filesystem watcher (`server/piWatcher.ts`) emitting debounced custom WebSocket events, build the safe Windows-aware `execFile` runner for `registry_validator.py`, `project_scanner.py`, and `backups/operations.log` (`server/piScripts.ts`), and expose the new `/__pi/*` endpoints in `server/piBridgePlugin.ts` with full Vitest integration tests.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/phases/3/RESEARCH.md
- src/types/registry.ts
- server/piBridgePlugin.ts
- server/__tests__/piBridgePlugin.test.ts

## Tasks

<task type="auto">
  <name>Create Telemetry Types &amp; Modular Vite ProjectIntelligence Watcher</name>
  <files>
    src/types/telemetry.ts
    server/piWatcher.ts
  </files>
  <action>
    Create the canonical Phase 3 TypeScript types and the Vite `server.watcher` module that continuously watches `ProjectIntelligence/Project/` and `ProjectIntelligence/backups/operations.log`.

    Steps:
    1. Create `src/types/telemetry.ts` exporting:
       - `ValidationSeverity = 'ERROR' | 'WARNING'`
       - `ValidationIssue` (`severity`, `code`, `category`, `record_id`, `message`)
       - `ValidationReport` (`project`, `valid`, `errors`, `warnings`, `checkedAt`)
       - `DriftTuple = [CollectionCategory, string, string]`
       - `DriftScanReport` (`project`, `mode`, `new_files`, `modified_files`, `stale_records`, `unchanged_files`, `committed`, `updated_registries?`, `committed_files?`, `checkedAt`)
       - `OperationLogEntry` (`timestamp`, `project`, `operation`, `status`, `modified_files`, `details`)
       - `PiRegistryChangedPayload` (`projectIds: string[]`, `files: string[]`, `timestamp: string`)
       - `PiOperationsUpdatedPayload` (`timestamp: string`)
       - `GraphLensMode = 'architecture' | 'blast-radius' | 'css-cascade' | 'health'`
       - `GraphLensOverlay` (`nodeColorOverrides?: ReadonlyMap<string, string>`, `highlightedNodeIds?: ReadonlySet<string>`, `highlightedEdgeIds?: ReadonlySet<string>`, `edgeColorOverrides?: ReadonlyMap<string, string>`, `dimUnmatched?: boolean`)
       - `NodeHealthStatus = 'missing' | 'stale' | 'orphan' | 'valid' | 'virtual'`
       - `HealthIssueSeverity = 'error' | 'warning' | 'info'`
       - `HealthIssueSource = 'static' | 'validator' | 'drift' | 'orphan'`
       - `HealthIssueItem` (`id`, `severity`, `source`, `code`, `nodeId: string | null`, `category`, `filePath?: string | null`, `message`)
       - `NodeHealthSummary` (`status: NodeHealthStatus`, `issues: HealthIssueItem[]`)
    2. Create `server/piWatcher.ts` exporting `setupPiWatcher(server: ViteDevServer, resolveRoot: () => string, options?: { watchDebounceMs?: number })` returning `{ ensureWatching: () => Promise<void>; dispose: () => void }`:
       - Define canonical 6-file set: `project_info.json`, `pages.json`, `components.json`, `functionalities.json`, `stylesheets.json`, `assets.json` and `PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/`.
       - Track `watchedTargets = new Set<string>()` and `disposed = false`. In `ensureWatching()`, check via `fs.stat(piRoot)` if `piRoot` exists; when it exists, idempotently call `server.watcher.add([projectsRoot, backupsRoot])` for targets not yet in `watchedTargets`. Watch `backupsRoot` (not `operations.log` directly) so `operations.log` creation/rotation is caught even if absent at boot.
       - Normalize paths with `path.resolve(...)` and compare case-insensitively on `process.platform === 'win32'`.
       - Listen to `'add'`, `'change'`, `'unlink'` on `server.watcher`:
         - If event is under `projectsRoot`, extract relative segments: require exact 2 segments (`<projectId>/<filename>`), `<projectId>` passes `PROJECT_ID_PATTERN`, and `<filename>` is in the canonical 6-file set (strictly ignoring `*.tmp` staging files and deeper subdirectories). Accumulate into `pendingProjects` and `pendingFiles`, and schedule debounced `server.ws.send('pi:registry-changed', { projectIds, files, timestamp })`.
         - For `'add'` or `'change'` matching exact `operationsLogPath` (`path.join(backupsRoot, 'operations.log')`), schedule separate debounced `server.ws.send('pi:operations-updated', { timestamp })` — ignore all backup snapshot directories under `backups/`.
       - Default `watchDebounceMs` to `180` (respecting `0` or positive overrides cleanly).
       - In `dispose()`, set `disposed = true`, `clearTimeout` both timers, and detach all registered listeners via `server.watcher.off(...)`. Attach `dispose()` to `server.httpServer?.once('close', dispose)` AND `server.watcher.once('close', dispose)` so no timer ever fires after shutdown or between tests.

    AVOID: Calling `server.watcher.add` on a non-existent `piRoot` once and never retrying, because chokidar v3 emits zero events if the watched ancestor root did not exist at registration time; also AVOID emitting events for `*.tmp` staging files or backup snapshot trees.
    USE: Lazy `ensureWatching()` + strict 2-segment canonical filename filtering + separate debounce timers with explicit listener removal on close.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/types/telemetry.ts` and `server/piWatcher.ts` compile cleanly under `npx tsc --noEmit` with zero errors.
  </done>
</task>

<task type="auto">
  <name>Create Safe Python CLI Runner, Operations Log Reader &amp; Bridge Endpoints</name>
  <files>
    server/piScripts.ts
    server/piBridgePlugin.ts
  </files>
  <action>
    Implement the zero-backend `execFile` bridge for `registry_validator.py`, `project_scanner.py`, and `backups/operations.log`, and mount the new `/__pi/*` routes in `server/piBridgePlugin.ts`.

    Steps:
    1. Create `server/piScripts.ts`:
       - Export `PiScriptConfig` (`pythonExecutable?: string`, `scriptsDir?: string`, `runner?: PiProcessRunner` for testability) and `PiScriptError` (carrying `statusCode: number` so `409` / `404` / `500` map cleanly).
       - Implement cached Windows-safe Python 3 probe `resolvePythonCommand(explicitExecutable?: string)`:
         - Check `explicitExecutable` or `process.env.PI_PYTHON` first; otherwise probe `win32`: `['python', []]`, `['py', ['-3']]`, `['python3', []]` (POSIX: `['python3', []]`, `['python', []]`) by executing `--version` with `shell: false`, `windowsHide: true`, timeout `5000`, verifying exit code `0` and stdout/stderr matching `/^Python 3\./i` (rejecting Windows Store stub aliases). Cache per resolved override key.
       - Resolve script path via `resolveScriptPath(piRoot, scriptName, scriptsDir)`: strictly allowlist ONLY `'registry_validator.py'` and `'project_scanner.py'`; prefer `scriptsDir` if provided, else check `path.join(piRoot, 'scripts', scriptName)`, falling back to `path.join(os.homedir(), '.gemini', 'config', 'skills', 'ProjectIntelligence', 'scripts', scriptName)`. Verify file exists (`fs.access`), throwing `500` with clear path message if absent.
       - Implement `execFile` invocation with `shell: false`, `windowsHide: true`, `maxBuffer: 4 * 1024 * 1024`, `env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }`:
         - `runValidation(piRoot, projectId, config)`: runs `registry_validator.py <projectId> --root <piRoot> --json` (`timeout: 15_000`). **CRITICAL**: when `execFile` rejects with `err.code === 2`, parse `err.stdout` as JSON because `registry_validator.py` exits `2` whenever `report.valid === false` while still printing valid JSON! Return `{ ...report, checkedAt: new Date().toISOString() }`.
         - `runDriftScan(piRoot, projectId, config)`: runs `project_scanner.py <projectId> --root <piRoot> --incremental --dry-run --json` (`timeout: 20_000`). Return `{ ...report, checkedAt: new Date().toISOString() }`. (NOTE: strictly `--incremental --dry-run` — NEVER `--discover`, because `--discover` skips SHA-256 hash comparison at `project_scanner.py:497`!)
         - `runIncrementalScan(piRoot, projectId, activeScans: Set<string>, config)`: if `activeScans.has(projectId)`, throw `PiScriptError(409, 'Incremental scan already in progress for project')`. Add `projectId` to `activeScans` in a `try/finally`, run `project_scanner.py <projectId> --root <piRoot> --incremental --json` (`timeout: 30_000`), and return `{ ...report, checkedAt: new Date().toISOString() }`.
       - Implement `readOperationsLog(piRoot, options?: { projectId?: string; limit?: number })`:
         - Read `path.join(piRoot, 'backups', 'operations.log')` UTF-8; return `[]` on `ENOENT`.
         - Split lines, ignore empty lines and malformed JSON lines without failing, filter by `entry.project === projectId` if provided, reverse to newest-first, and slice clamped `limit` (`1..200`, default `50`).
    2. Update `server/piBridgePlugin.ts`:
       - Extend `PiBridgePluginOptions` with optional `watchDebounceMs?: number`, `pythonExecutable?: string`, `scriptsDir?: string`, `scriptRunner?: PiProcessRunner`.
       - Initialize `const watcher = setupPiWatcher(server, () => resolvePiRoot(options.piRoot), { watchDebounceMs: options.watchDebounceMs });` inside `configureServer` and call `void watcher.ensureWatching();` at startup AND whenever `/__pi/health` or `/__pi/projects` runs (so delayed `piRoot` creation attaches automatically).
       - Add `const activeScans = new Set<string>();` inside `piBridgePlugin`.
       - Expose routes using a uniform match (`/^\/__pi\/projects\/(.*)\/(registries|validate|drift|scan)$/`) enforcing `isLocalhostHost(req.headers.host)` and `resolveSafeProjectDir(projectsRoot, rawId)` + verifying `project_info.json` exists (`404` if missing):
         - `GET /__pi/projects/:id/validate` → `405` non-GET, `403` non-localhost, `400` bad ID, `404` missing project, `200` `ValidationReport`.
         - `GET /__pi/projects/:id/drift` → `405` non-GET, `403` non-localhost, `400` bad ID, `404` missing project, `200` `DriftScanReport`.
         - `POST /__pi/projects/:id/scan` → `405` non-POST, `403` if `!isLocalhostHost` or `req.headers['x-ag-action'] !== 'scan'`, `400` bad ID, `404` missing project, `409` if scan already running, `200` `DriftScanReport`.
         - `GET /__pi/operations` → `405` non-GET, `403` non-localhost; parse query params (`URL` relative to `http://127.0.0.1`), validate optional `project` param against `PROJECT_ID_PATTERN` (`400` if invalid), parse `limit`, return `200` `{ operations }`.
       - Ensure `POST /__pi/shutdown` also calls `watcher.dispose()` before closing the server.

    AVOID: Using `shell: true`, passing raw query/body flags into Python, failing HTTP 500 when `registry_validator.py` exits `2`, or using `--discover` for drift checks.
    USE: `execFile` with `shell: false`, strict script allowlist, `PYTHONUTF8=1`, exit-code-2 JSON recovery, and `X-AG-Action: scan` CSRF protection.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `server/piScripts.ts` and `server/piBridgePlugin.ts` pass `npx tsc --noEmit` with zero errors and keep all existing Phase 1 routes intact.
  </done>
</task>

<task type="auto">
  <name>Add Integration Tests for Vite Watcher, Operations Log &amp; Python Bridge Endpoints</name>
  <files>
    server/__tests__/piLiveAndScripts.test.ts
  </files>
  <action>
    Create comprehensive Vite dev-server integration tests verifying `piWatcher`, `operations.log` parsing, and the `/validate`, `/drift`, `/scan`, and `/operations` bridge routes without mutating real user registries.

    Steps:
    1. Create `server/__tests__/piLiveAndScripts.test.ts` following the `startBridgeServer` + temp directory isolation pattern from `server/__tests__/piBridgePlugin.test.ts` (`ws: false` + `vi.spyOn(server.ws, 'send')`, `watchDebounceMs: 40`).
    2. Test watcher behaviors:
       - Writing a canonical registry file (`Project/demo/pages.json`) emits exactly one coalesced `pi:registry-changed` WebSocket payload containing `projectIds: ['demo']` and `files: ['pages.json']`.
       - Writing `.pages.json.123.tmp` staging files or snapshot files under `backups/demo/2026-12-17_snap/pages.json` emits ZERO WebSocket events.
       - Appending a line to `backups/operations.log` emits `pi:operations-updated`.
       - Lazy watch attachment: starting the server when `piRoot` does not exist yet, then creating `piRoot/Project/demo/project_info.json` and calling `GET /__pi/health`, attaches the watcher and detects subsequent changes to `Project/demo/components.json`.
       - After `await server.close()`, subsequent file writes emit zero WebSocket calls and leave no dangling timers.
    3. Test operations log & Python script endpoints (using a deterministic fake `scriptRunner` in `PiBridgePluginOptions` plus at least one real `execFile` verification if Python 3 is present on the host):
       - `GET /__pi/operations?project=demo&limit=2` returns newest-first entries, ignores malformed/blank JSONL lines, returns `[]` when missing, and rejects invalid `project` query values with `400`.
       - `GET /__pi/projects/demo/validate` handles both exit code `0` (`valid: true`) and exit code `2` (`valid: false` with errors) as HTTP `200` JSON, and rejects traversal (`..%2F..`) with `400`, non-localhost `Host` with `403`, and unknown project with `404`.
       - `GET /__pi/projects/demo/drift` passes `['--incremental', '--dry-run', '--json']` (never `'--discover'`) and returns `200`.
       - `POST /__pi/projects/demo/scan` rejects `GET` (`405`), rejects missing `X-AG-Action: scan` header (`403`), returns `409 Conflict` when a scan is already in-flight for `demo`, and succeeds (`200`) with `['--incremental', '--json']` once clear.

    AVOID: Mutating `~/.gemini/config/skills/ProjectIntelligence` or leaving open temp servers/timers across tests.
    USE: Isolated `os.tmpdir()` directories, `vi.spyOn(server.ws, 'send')`, and thorough positive + negative assertions.
  </action>
  <verify>
    npx vitest run
  </verify>
  <done>
    All existing tests plus every test in `server/__tests__/piLiveAndScripts.test.ts` pass via `npx vitest run` with zero warnings or open handles.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `npx tsc --noEmit` exits 0
- [ ] `npx vitest run` passes all Phase 1, Phase 2, and Plan 3.1 watcher/bridge integration tests
- [ ] Watcher filters strictly to the 6 canonical JSON files and `backups/operations.log`, ignoring `*.tmp` and backup snapshots
- [ ] `/validate` handles exit code 2 JSON cleanly, `/drift` uses `--incremental --dry-run --json`, and `/scan` requires `POST` + `X-AG-Action: scan` + per-project 409 lock

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
