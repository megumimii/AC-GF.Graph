---
phase: 4
plan: 5
wave: 3
depends_on: [4]
gap_closure: false
files_modified:
  - src/components/SideRail.tsx
  - src/components/TopBar.tsx
  - src/App.tsx
  - src/lib/__tests__/phase4Integration.test.ts
  - update-logs.md
autonomous: true

must_haves:
  truths:
    - "SideRail switches cleanly across graph, overview, backups, and portability views"
    - "TopBar indicates Read-Only Imported Snapshot mode with an Exit Snapshot button and disables mutating Validate/Refresh triggers while viewing an imported snapshot"
    - "App.tsx wires backup listing, snapshot loading, backup creation, rollback execution + live graph refresh, reconcile dry-run/apply, imported snapshot inspection, and NodeInspector projectRootPath/piRoot props"
    - "Full verification passes: npm run typecheck, npm test, npm run build, Python unittest suite, and AG-CF.Graph registry sync/validation"
  artifacts:
    - "Updated src/components/SideRail.tsx, src/components/TopBar.tsx, and src/App.tsx"
    - "src/lib/__tests__/phase4Integration.test.ts"
    - "Updated update-logs.md"
  key_links:
    - "App.tsx renders BackupRollbackView when activeView === 'backups' and PortabilityView when activeView === 'portability'"
    - "Rollback or Reconcile Apply triggers silentRefreshWorkspace and runValidationAndDrift to keep the circular graph and health telemetry synchronized"
---

# Plan 4.5: Workbench Wiring, Read-Only Imported Snapshot Mode & Phase 4 Verification

## Objective
Wire all Phase 4 views (`BackupRollbackView`, `PortabilityView`, `NodeInspector` quick actions, `TelemetryDrawer` reconcile shortcut, and Read-Only Imported Snapshot mode) into `SideRail.tsx`, `TopBar.tsx`, and `App.tsx`, add end-to-end Phase 4 integration tests, run the complete TypeScript + Python verification suites, and synchronize `AG-CF.Graph` in `ProjectIntelligence`.

## Context
- .gsd/SPEC.md
- .gsd/DESIGN.md
- src/components/SideRail.tsx
- src/components/TopBar.tsx
- src/App.tsx
- update-logs.md

## Tasks

<task type="auto">
  <name>Wire SideRail, TopBar Snapshot Mode &amp; App.tsx Phase 4 Workflows</name>
  <files>
    src/components/SideRail.tsx
    src/components/TopBar.tsx
    src/App.tsx
  </files>
  <action>
    1. Update `src/components/SideRail.tsx`:
       - Extend `WorkbenchView = 'graph' | 'overview' | 'backups' | 'portability'`.
       - Add two clean icon buttons in the top rail group (matching existing SVG stroke/sizing conventions): **Backups & Rollback** (`activeView === 'backups'`) and **Import / Export** (`activeView === 'portability'`).

    2. Update `src/components/TopBar.tsx`:
       - Add optional props `importedSnapshotName?: string | null` and `onExitSnapshot?: () => void`.
       - When `importedSnapshotName` is truthy, render a crisp read-only snapshot indicator + **Exit Snapshot** button (`ag-btn`), disable `Validate` and `Refresh` buttons (and project selector) so users cannot confuse snapshot inspection with live disk state.

    3. Update `src/App.tsx`:
       - Add state for:
         - `backups`, `selectedBackupId`, `selectedSnapshotBundle`, `isLoadingBackups`, `isLoadingSnapshot`, `isCreatingBackup`, `isRollingBack`, `backupError`
         - `reconcileReport`, `isRunningReconcile`
         - `importedSnapshot: ImportedRegistryResult | null`
       - Compute `activeBundle = importedSnapshot ? importedSnapshot.bundle : bundle` so `normalizedGraph`, `GraphCanvas`, `ProjectOverview`, `NodeInspector`, `BlastRadiusPanel`, and `CssCascadePanel` all seamlessly render either the live registry or the imported read-only snapshot without touching disk.
       - When `activeView === 'backups'` and `selectedProjectId` is set (and not in snapshot mode), load `fetchProjectBackups(selectedProjectId)` and auto-select/load the latest backup snapshot for live client-side diffing.
       - Implement handlers:
         - `handleCreateBackup(label)` → `createProjectBackup`, reload backups list + operations log.
         - `handleConfirmRollback(backupId)` → `rollbackProjectToBackup`, reload live registries + validation/drift + operations log + refresh backups.
         - `handlePreviewReconcile()` → `fetchReconcilePreview` and `handleApplyReconcile(pruneMissing)` → `applyProjectReconcile`, reload live registries + validation/drift + operations log.
         - `handleImportSnapshot(result)` → store `importedSnapshot`, reset selection/lens safely, switch `activeView` to `'graph'` so the user immediately sees the imported circular graph.
         - `handleExitSnapshot()` → clear `importedSnapshot` and reset selection back to the live project bundle.
       - Pass `projectRootPath={activeBundle?.project_info.root_path ?? null}` and `piRoot={piRoot}` to `NodeInspector`, and `onOpenReconcile={() => setActiveView('backups')}` to `TelemetryDrawer`.
       - Guard `usePiLiveSync` callbacks when `importedSnapshot !== null` so live file watcher updates don't silently clobber an inspected imported snapshot (keep live `bundle` refreshed or reload cleanly on `Exit Snapshot`).
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `SideRail.tsx`, `TopBar.tsx`, and `App.tsx` compile cleanly under `npx tsc --noEmit` with full Phase 4 state wiring and snapshot isolation.
  </done>
</task>

<task type="auto">
  <name>Add Phase 4 Integration Tests, Run Full Verification Suites &amp; Sync Logs/Registry</name>
  <files>
    src/lib/__tests__/phase4Integration.test.ts
    update-logs.md
  </files>
  <action>
    1. Create `src/lib/__tests__/phase4Integration.test.ts` testing realistic end-to-end Phase 4 flows:
       - Export real-shaped `ProjectRegistryBundle` to `.md` and `.txt` → `parseImportedRegistry` → `normalizeProjectRegistries` produces identical node/edge counts and preserved descriptions/classes.
       - Backup diff → rollback flow against a temporary `ProjectIntelligence` workspace + `piBridgePlugin` (stubbed runner simulating rollback file restore + `computeRegistryDiff` matching the mutated vs backup bundle).
       - Node selection → `buildCompactContextMarkdown`, `buildBatchGetCommand`, and `buildIdeFileUri` output verification.
    2. Run the complete verification suite after all edits:
       - `npm run typecheck`
       - `npm test`
       - `npm run build`
       - `python -m unittest discover -s "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\tests" -v`
    3. Update `update-logs.md` with a concise Phase 4 summary.
    4. Synchronize `AG-CF.Graph` in `ProjectIntelligence`:
       - Run `project_scanner.py AG-CF.Graph --incremental` and `registry_validator.py AG-CF.Graph` to verify 0 errors on the project's own registry.
  </action>
  <verify>
    npm run typecheck && npm test && npm run build
  </verify>
  <done>
    All TypeScript checks, Vitest tests, Vite production build, Python scanner unit tests, and ProjectIntelligence registry validation pass after final edits.
  </done>
</task>

## Success Criteria
- [ ] All Phase 4 workflows (`Backup/Rollback`, `Reconcile Dry-Run/Apply`, `.md/.txt Import/Export`, `Copy Context`, `Copy batch-get`, `Open in IDE`) work end-to-end.
- [ ] `npm run typecheck`, `npm test`, `npm run build`, and Python `unittest` suite all pass with zero failures.
- [ ] `update-logs.md` and `ProjectIntelligence/Project/AG-CF.Graph` are synchronized.
