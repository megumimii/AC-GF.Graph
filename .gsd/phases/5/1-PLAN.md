---
phase: 5
plan: 1
wave: 1
depends_on: []
gap_closure: false
files_modified:
  - .gsd/phases/5/AUDIT.md
  - src/styles/workbench.css
  - src/hooks/usePiHealth.ts
  - src/hooks/usePiBackups.ts
  - src/App.tsx
autonomous: true

must_haves:
  truths:
    - ".gsd/phases/5/AUDIT.md records concrete findings from auditing AG-CF.Graph against .gsd/DESIGN.md, anti-ui-slop, impeccable (Operate mode + craft-floor.md), and ProjectIntelligence's CSS analyzer"
    - "All concrete UI/a11y/overflow/polish findings are resolved and confirmed dead or duplicate CSS selectors are pruned from src/styles/workbench.css without visual regressions"
    - "src/App.tsx is materially simplified by extracting src/hooks/usePiHealth.ts and src/hooks/usePiBackups.ts while preserving 100% of existing behavior and passing typecheck, tests, and production build"
  artifacts:
    - ".gsd/phases/5/AUDIT.md"
    - "src/hooks/usePiHealth.ts and src/hooks/usePiBackups.ts"
    - "Refactored src/App.tsx and cleaned src/styles/workbench.css"
  key_links:
    - "src/App.tsx composes usePiHealth() and usePiBackups() with clean project-switch and snapshot-mode guards"
    - "src/styles/workbench.css uses only src/styles/tokens.css custom properties with matte obsidian surfaces and restrained <8% purple accent"
---

# Plan 5.1: UI Craft Audit (`anti-ui-slop` / `impeccable`), Dead-CSS Pruning & `App.tsx` Ponytail Simplification

## Objective
Audit the `AG-CF.Graph` UI against `.gsd/DESIGN.md`, `anti-ui-slop`, and `impeccable` (`Operate` mode), fix any concrete craft/contrast/layout defects, prune confirmed unused CSS rules from `src/styles/workbench.css`, and simplify the 1,534-line `src/App.tsx` by extracting cohesive `usePiHealth` and `usePiBackups` hooks (`ponytail` principle: minimal clean structure, zero behavior change).

## Context
- .gsd/DESIGN.md
- .gsd/phases/5/RESEARCH.md
- C:\Users\Isaac\.gemini\config\skills\impeccable\reference\craft-floor.md
- src/styles/tokens.css
- src/styles/workbench.css
- src/App.tsx

## Tasks

<task type="auto">
  <name>Run Craft &amp; CSS Audit and Record Findings in AUDIT.md</name>
  <files>
    .gsd/phases/5/AUDIT.md
  </files>
  <action>
    1. Read `C:\Users\Isaac\.gemini\config\skills\impeccable\reference\craft-floor.md` (if present) alongside `.gsd/DESIGN.md`.
    2. Run `python "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py" AG-CF.Graph --reconcile --dry-run --json` to capture CSS `potentially_unused_classes`, `missing_classes`, and `broken_imports` on `AG-CF.Graph` itself.
    3. Audit `src/styles/workbench.css` and components (`TopBar.tsx`, `SideRail.tsx`, `CanvasToolbar.tsx`, `LensBar.tsx`, `NodeInspector.tsx`, `TelemetryDrawer.tsx`, `BackupRollbackView.tsx`, `PortabilityView.tsx`, `ProjectOverview.tsx`) for:
       - Strictly circular graph nodes (`sdfCircle` / `defaultNodeType: 'circle'`).
       - Purple `<8%` restraint (logo, active nav/ring, 1 primary CTA/card per view — no purple washes on secondary surfaces).
       - Contrast, focus-visible accessibility, `tabular-nums` alignment on counters, modal Escape/backdrop handling, responsive fit at `1024px` and `1440px`, and dead/duplicate CSS selectors.
    4. Write a concise, evidence-backed checklist to `.gsd/phases/5/AUDIT.md` separating confirmed issues to fix from verified passes.

    AVOID: Inventing speculative redesigns or violating `.gsd/DESIGN.md` Obsidian Telemetry Workbench tokens.
  </action>
  <verify>
    Test-Path ".gsd/phases/5/AUDIT.md"
  </verify>
  <done>
    `.gsd/phases/5/AUDIT.md` exists and lists verified passes, CSS analyzer findings, and concrete fixes to apply.
  </done>
</task>

<task type="auto">
  <name>Apply UI Polish Fixes &amp; Prune Confirmed Dead CSS in workbench.css</name>
  <files>
    src/styles/workbench.css
  </files>
  <action>
    1. Address every concrete CSS/visual/a11y finding recorded in `.gsd/phases/5/AUDIT.md` (e.g., consistent `:focus-visible` styling, responsive overflow guards at `<= 1024px`, crisp `1px` hairlines, restrained purple usage).
    2. Cross-check every candidate unused class from the CSS audit across `src/**/*.{ts,tsx}` (including template literals and `className` expressions) before removing it, and delete ONLY confirmed dead or verbatim-duplicate selectors from `src/styles/workbench.css`.
    3. Update `.gsd/phases/5/AUDIT.md` checkboxes marking applied fixes.

    AVOID: Removing any class referenced dynamically (e.g., `data-*` attribute hooks or template-literal class prefixes).
  </action>
  <verify>
    npm run build; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm test
  </verify>
  <done>
    All concrete CSS/UI polish findings are resolved, confirmed dead CSS is pruned, and `npm run build` + `npm test` pass with zero errors.
  </done>
</task>

<task type="auto">
  <name>Extract usePiHealth and usePiBackups Hooks to Simplify src/App.tsx</name>
  <files>
    src/hooks/usePiHealth.ts
    src/hooks/usePiBackups.ts
    src/App.tsx
  </files>
  <action>
    Refactor `src/App.tsx` (currently 1,534 lines) cleanly following `ponytail` principles — move cohesive state machines without changing any prop contracts or runtime behavior:
    1. Create `src/hooks/usePiHealth.ts`:
       - Encapsulate `validationReport`, `driftReport`, `isValidating`, `isScanning`, `validationError`, `isValidationStale`, `operations`, `isLoadingOperations`, `operationsError`, `operationsScope`, `hasUnreadOperations`, sequence refs (`validationSeqRef`, `scanSeqRef`, `opsSeqRef`), debounced health refresh timer + unmount cleanup, and `runValidate`, `runDriftCheck`, `runValidationAndDrift`, `runIncrementalScan`, `loadOperations`, `resetHealthState`.
    2. Create `src/hooks/usePiBackups.ts`:
       - Encapsulate `backups`, `selectedBackupId`, `selectedSnapshotBundle`, `isLoadingBackups`, `isLoadingSnapshot`, `isCreatingBackup`, `isRollingBack`, `backupError`, `reconcileReport`, `isRunningReconcile`, sequence refs, and `loadBackups`, `selectBackup`, `createBackup`, `confirmRollback`, `previewReconcile`, `applyReconcile`, `resetBackupState`.
    3. Update `src/App.tsx` to compose `usePiHealth` and `usePiBackups`, preserving all existing Race/Seq guards, Imported Snapshot read-only guards, WebSocket refresh callbacks, and keyboard shortcuts (`Escape`). Confirm `src/App.tsx` line count drops substantially (target `< 900` lines).

    AVOID: Adding React Context providers, global stores, or extra wrapper components nobody asked for.
  </action>
  <verify>
    npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build
  </verify>
  <done>
    `src/App.tsx` composes `usePiHealth` and `usePiBackups` cleanly with materially reduced line count, and `npm run typecheck`, `npm test`, and `npm run build` all pass.
  </done>
</task>

## Success Criteria
- [ ] `.gsd/phases/5/AUDIT.md` documents the completed UI craft & CSS audit with all concrete findings resolved.
- [ ] `src/App.tsx` is simplified via `usePiHealth.ts` and `usePiBackups.ts` with zero behavioral regressions.
- [ ] `npm run typecheck`, `npm test`, and `npm run build` pass cleanly.
