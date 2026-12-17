---
phase: 4
plan: 2
wave: 1
depends_on: []
gap_closure: false
files_modified:
  - src/types/telemetry.ts
  - server/piScripts.ts
  - server/piBridgePlugin.ts
  - src/lib/piClient.ts
  - src/lib/registryDiff.ts
  - server/__tests__/piBackupsAndReconcile.test.ts
  - src/lib/__tests__/registryDiff.test.ts
autonomous: true

must_haves:
  truths:
    - "server/piScripts.ts allowlists transaction_manager.py alongside registry_validator.py and project_scanner.py, validates backupId strictly against traversal, and prevents concurrent mutations via a per-project lock (409)"
    - "server/piBridgePlugin.ts serves GET /backups, GET /backups/:backupId, POST /backups (X-AG-Action: backup), POST /rollback (X-AG-Action: rollback + X-AG-Confirm: rollback), GET /reconcile (dry-run), and POST /reconcile (X-AG-Action: reconcile) strictly on localhost"
    - "src/lib/registryDiff.ts computes accurate client-side pre-rollback diffs across project_info and all 5 collection categories (added, removed, modified + changed fields)"
    - "Vitest unit and integration tests verify both happy paths and security rejections (400 traversal, 403 missing headers/non-localhost, 404 missing backup/project, 409 lock)"
  artifacts:
    - "Extended src/types/telemetry.ts, server/piScripts.ts, server/piBridgePlugin.ts, and src/lib/piClient.ts"
    - "Pure client diff module src/lib/registryDiff.ts"
    - "Passing tests in server/__tests__/piBackupsAndReconcile.test.ts and src/lib/__tests__/registryDiff.test.ts"
  key_links:
    - "server/piBridgePlugin.ts delegates backup/rollback/reconcile actions to server/piScripts.ts and reads snapshot bundles safely from backups/<projectId>/<backupId>/"
    - "src/lib/piClient.ts exposes typed wrappers matching every new /__pi/projects/:id/* endpoint"
---

# Plan 4.2: Backup, Rollback & Reconcile Bridge Endpoints + Client-Side Pre-Rollback Diff Engine

## Objective
Extend the zero-backend Vite bridge (`server/piScripts.ts`, `server/piBridgePlugin.ts`) and typed client (`src/lib/piClient.ts`) to support listing/reading/creating backups, executing atomic rollbacks via `transaction_manager.py`, and running Reconcile Dry-Run/Apply via `project_scanner.py`, paired with a pure client-side pre-rollback diff engine (`src/lib/registryDiff.ts`).

## Context
- .gsd/SPEC.md
- .gsd/phases/4/RESEARCH.md
- src/types/registry.ts
- src/types/telemetry.ts
- server/piScripts.ts
- server/piBridgePlugin.ts
- src/lib/piClient.ts

## Tasks

<task type="auto">
  <name>Add Phase 4 Telemetry Types &amp; Extend piScripts with Backup/Rollback/Reconcile Runners</name>
  <files>
    src/types/telemetry.ts
    server/piScripts.ts
  </files>
  <action>
    1. Extend `src/types/telemetry.ts` with Phase 4 types:
       - `BackupSnapshotSummary` (`id`, `createdAt`, `label`, `filesPresent`, `isComplete`)
       - `BackupCreateResult` (`project`, `backupId`, `status`, `createdAt`)
       - `RollbackResult` (`project`, `backupId`, `restoredFiles`, `committed`, `rolledBackAt`)
       - `ReconcileReport` extending/compatible with `DriftScanReport` plus optional `summary`, `broken_imports`, `circular_dependencies`, `missing_headers`, `malformed_headers`, `css_analysis`, `reclassification_candidates`
       - `RecordDiffEntry` (`id`, `category`, `kind: 'added' | 'removed' | 'modified'`, `changedFields: string[]`, `name?: string`)
       - `CategoryDiffSummary` (`category`, `added`, `removed`, `modified`, `entries: RecordDiffEntry[]`)
       - `RegistryDiffSummary` (`projectInfoChangedFields: string[]`, `categories: CategoryDiffSummary[]`, `totalAdded`, `totalRemoved`, `totalModified`, `totalChanges`)

    2. Extend `server/piScripts.ts`:
       - Expand `ALLOWED_PI_SCRIPTS` to include `'transaction_manager.py'`.
       - Add `BACKUP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/` and `validateBackupId(rawId: string): string` throwing `PiScriptError(400, 'Invalid backup ID')` on bad format, `.`, `..`, `/`, or `\`.
       - Parse `YYYYMMDDTHHMMSSZ_<label>` folder names into ISO timestamp + label metadata (`listProjectBackups(piRoot, projectId)` reading `backups/<projectId>/` or validating snapshot completeness across the 6 canonical files).
       - Implement `createProjectBackup(piRoot, projectId, label, activeMutations, config)` invoking `transaction_manager.py backup <projectId> --label <safeLabel> --root <piRoot>`.
       - Implement `runProjectRollback(piRoot, projectId, backupId, activeMutations, config)` invoking `transaction_manager.py rollback <projectId> --backup-id <backupId> --root <piRoot>` under `activeMutations` lock (`409` if already mutating).
       - Implement `runReconcileDryRun(piRoot, projectId, config)` invoking `project_scanner.py <projectId> --root <piRoot> --reconcile --dry-run --json` and `runReconcileApply(piRoot, projectId, pruneMissing, activeMutations, config)` invoking `project_scanner.py <projectId> --root <piRoot> --reconcile --apply [--prune-missing] --json` under the same per-project `activeMutations` lock.

    AVOID: Accepting unvalidated `label` or `backupId` values into CLI args (`label` must be sanitized to `^[A-Za-z0-9_-]{1,48}$` with fallback `'manual'`; `shell: false` remains mandatory).
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/types/telemetry.ts` and `server/piScripts.ts` compile cleanly under `npx tsc --noEmit` with strict allowlisting, `backupId` validation, and shared per-project mutation lock.
  </done>
</task>

<task type="auto">
  <name>Mount Backup, Rollback &amp; Reconcile Endpoints in Bridge Plugin &amp; Client API</name>
  <files>
    server/piBridgePlugin.ts
    src/lib/piClient.ts
  </files>
  <action>
    1. In `server/piBridgePlugin.ts`:
       - Extract a reusable `loadProjectBundleFromDir(dirPath, fallbackId)` helper (already `loadProjectBundle`) so both live `Project/<id>/` and `backups/<id>/<backupId>/` reuse the exact same bundle loader without code duplication.
       - Share `const activeMutations = new Set<string>();` across `scan`, `backup`, `rollback`, and `reconcile` apply operations.
       - Read optional small JSON request bodies safely (cap at 16 KB, reject malformed JSON with `400`).
       - Add endpoints under `/__pi/projects/:id/*` (all enforcing `isLocalhostHost(req.headers.host)`, `resolveSafeProjectDir`, and `project_info.json` existence):
         - `GET /__pi/projects/:id/backups` → `{ backups: BackupSnapshotSummary[] }`
         - `GET /__pi/projects/:id/backups/:backupId` → validate `backupId` (`400` if invalid/traversal), verify snapshot folder exists (`404` if missing), load and return `ProjectRegistryBundle`
         - `POST /__pi/projects/:id/backups` → requires `X-AG-Action: backup` (`403` otherwise); optional `{ label?: string }` body; returns `200` `BackupCreateResult`
         - `POST /__pi/projects/:id/rollback` → requires `X-AG-Action: rollback` AND `X-AG-Confirm: rollback` (`403` otherwise); `{ backupId: string }` body (`400` if missing/invalid); returns `200` `RollbackResult`
         - `GET /__pi/projects/:id/reconcile` → read-only `--reconcile --dry-run --json`, returns `200` `ReconcileReport`
         - `POST /__pi/projects/:id/reconcile` → requires `X-AG-Action: reconcile` (`403` otherwise); optional `{ pruneMissing?: boolean }`; returns `200` `ReconcileReport`

    2. In `src/lib/piClient.ts`:
       - Add `fetchProjectBackups`, `fetchBackupSnapshot`, `createProjectBackup`, `rollbackProjectToBackup`, `fetchReconcilePreview`, and `applyProjectReconcile` using the existing `readBridgeJson` helper and required confirmation headers.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    All 6 bridge routes and matching `piClient.ts` helpers compile cleanly with zero TypeScript errors.
  </done>
</task>

<task type="auto">
  <name>Implement Client-Side Pre-Rollback Diff Engine &amp; Add Bridge/Diff Tests</name>
  <files>
    src/lib/registryDiff.ts
    src/lib/__tests__/registryDiff.test.ts
    server/__tests__/piBackupsAndReconcile.test.ts
  </files>
  <action>
    1. Create `src/lib/registryDiff.ts` exporting `computeRegistryDiff(current: ProjectRegistryBundle, snapshot: ProjectRegistryBundle): RegistryDiffSummary`:
       - Compare `project_info` top-level fields (ignoring nothing, sorting changed keys deterministically).
       - For each category in `['pages', 'components', 'functionalities', 'stylesheets', 'assets']`, compare `current[cat].records` vs `snapshot[cat].records`:
         - Record in `snapshot` but not `current` → `kind: 'added'` (restoring snapshot re-adds it).
         - Record in `current` but not `snapshot` → `kind: 'removed'` (restoring snapshot removes it).
         - Record in both with unequal fields → `kind: 'modified'` with sorted `changedFields`.
       - Return zero totals cleanly when bundles are identical.
    2. Create `src/lib/__tests__/registryDiff.test.ts` testing:
       - Identical bundles produce `totalChanges === 0`.
       - Added, removed, and modified records across multiple categories + `project_info` differences produce exact counts and `changedFields`.
    3. Create `server/__tests__/piBackupsAndReconcile.test.ts` spinning up a real `piBridgePlugin` with a temp `piRoot` and stubbed `scriptRunner` verifying:
       - `GET /backups` lists newest-first snapshots with completeness flags.
       - `GET /backups/:backupId` returns snapshot `ProjectRegistryBundle` and rejects `../secret` with `400` and missing backup with `404`.
       - `POST /backups` and `POST /rollback` reject missing confirmation headers (`403`), enforce `409` on concurrent mutation, and invoke `transaction_manager.py` with exact expected args on valid requests.
       - `GET /reconcile` and `POST /reconcile` enforce headers, pass `--reconcile --dry-run --json` vs `--reconcile --apply --json` (and `--prune-missing`), and return parsed reports.
  </action>
  <verify>
    npx vitest run src/lib/__tests__/registryDiff.test.ts server/__tests__/piBackupsAndReconcile.test.ts
  </verify>
  <done>
    All tests in `registryDiff.test.ts` and `piBackupsAndReconcile.test.ts` pass, covering both normal operations and 400/403/404/409 failure cases.
  </done>
</task>

## Success Criteria
- [ ] `computeRegistryDiff` produces exact deterministic diffs across all 6 registries.
- [ ] All backup, rollback, and reconcile HTTP bridge endpoints validate host, IDs, confirmation headers, and concurrency locks.
- [ ] `npx tsc --noEmit` and `npx vitest run src/lib/__tests__/registryDiff.test.ts server/__tests__/piBackupsAndReconcile.test.ts` pass with 0 errors.
