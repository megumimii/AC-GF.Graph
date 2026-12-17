---
phase: 4
plan: 4
wave: 2
depends_on: [2, 3]
gap_closure: false
files_modified:
  - src/components/BackupRollbackView.tsx
  - src/components/PortabilityView.tsx
  - src/components/NodeInspector.tsx
  - src/components/TelemetryDrawer.tsx
  - src/styles/workbench.css
autonomous: true

must_haves:
  truths:
    - "BackupRollbackView displays newest-first snapshots, creates named backups, computes and displays a live client-side pre-rollback RegistryDiffSummary for the selected snapshot, gates rollback behind an explicit confirmation modal, and exposes Reconcile Dry-Run preview + Apply Reconcile controls"
    - "PortabilityView supports one-click .md and .txt downloads/copy plus .md/.txt file upload or paste import previewing record counts, parse mode, warnings, and triggering read-only Imported Snapshot graph inspection"
    - "NodeInspector adds Copy Context, Copy batch-get, and safe Open in IDE quick actions without breaking L1-L4 layout"
    - "All new UI adheres strictly to .gsd/DESIGN.md (Obsidian Telemetry Workbench: matte charcoal surfaces, 1px borders, restrained #8b5cf6 purple on primary CTA/active states only, no gradients or card-inside-card clutter)"
  artifacts:
    - "src/components/BackupRollbackView.tsx"
    - "src/components/PortabilityView.tsx"
    - "Updated src/components/NodeInspector.tsx, src/components/TelemetryDrawer.tsx, and src/styles/workbench.css"
  key_links:
    - "BackupRollbackView uses computeRegistryDiff() from src/lib/registryDiff.ts for pre-rollback diffs"
    - "PortabilityView uses exportRegistryToMarkdown/Text and parseImportedRegistry from src/lib/registryPortability.ts"
    - "NodeInspector uses buildCompactContextMarkdown, buildBatchGetCommand, and buildIdeFileUri from src/lib/agentContext.ts"
---

# Plan 4.4: Backup/Rollback & Reconcile View, `.md`/`.txt` Portability View & Node Inspector Quick Actions

## Objective
Build the Phase 4 UI views and inspector actions matching `.gsd/DESIGN.md` ("Obsidian Telemetry Workbench"): `BackupRollbackView` (Backup Manager, Client-Side Pre-Rollback Diff, Confirmation Modal, and Scanner Reconcile Dry-Run/Apply), `PortabilityView` (`.md`/`.txt` Export & Read-Only Snapshot Import), and `NodeInspector` Agent Quick Actions (`Copy Context`, `Copy batch-get`, `Open in IDE`).

## Context
- .gsd/DESIGN.md
- src/styles/tokens.css
- src/styles/workbench.css
- src/components/NodeInspector.tsx
- src/components/TelemetryDrawer.tsx
- src/lib/registryDiff.ts
- src/lib/registryPortability.ts
- src/lib/agentContext.ts

## Tasks

<task type="auto">
  <name>Build BackupRollbackView (Snapshots, Client-Side Diff, Rollback Modal &amp; Reconcile Controls)</name>
  <files>
    src/components/BackupRollbackView.tsx
  </files>
  <action>
    Create `src/components/BackupRollbackView.tsx` styled cleanly with existing `.ag-*` workbench primitives and `.gsd/DESIGN.md` tokens:
    - Props: `projectId`, `currentBundle`, `backups`, `selectedBackupId`, `selectedSnapshotBundle`, `isLoadingBackups`, `isLoadingSnapshot`, `isCreatingBackup`, `isRollingBack`, `reconcileReport`, `isRunningReconcile`, `errorMessage`, `isSnapshotReadOnly`, plus callbacks `onRefreshBackups`, `onSelectBackup`, `onCreateBackup(label)`, `onConfirmRollback(backupId)`, `onPreviewReconcile()`, `onApplyReconcile(pruneMissing)`.
    - **Create Named Backup** bar: label input + `Create Backup` button (disabled in `isSnapshotReadOnly` mode).
    - **Two-column layout**:
      - Left pane: scrollable snapshot list (`backup.id`, formatted timestamp, label badge, incomplete warning badge if `!isComplete`, active selection row).
      - Right pane: **Pre-Rollback Diff Preview** computed via `computeRegistryDiff(currentBundle, selectedSnapshotBundle)` showing `project_info` changed fields and per-category added/removed/modified counts + expandable record entries (`+`, `-`, `~` with `changedFields`), plus primary danger/confirm **Restore Snapshot…** button.
    - **Explicit Rollback Confirmation Modal** (`role="dialog"`, `aria-modal="true"`): reiterates target `backupId`, exact total changes (`added`, `removed`, `modified`), and requires clicking **Confirm Rollback** (invoking `onConfirmRollback(backupId)`) or **Cancel**.
    - **Scanner Reconciliation Panel**: compact toolbar with **Preview Reconcile (Dry-Run)** and **Apply Reconcile** (plus optional `Prune missing records` checkbox) displaying concise counts (`new_files`, `modified_files`, `stale_records`, `broken_imports`, `circular_dependencies`, `missing_headers`, `potentially_unused_classes`) when `reconcileReport` is loaded.

    AVOID: Multi-stop gradients, purple washes on secondary cards, or auto-executing rollback without the modal confirmation.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/components/BackupRollbackView.tsx` compiles cleanly under `npx tsc --noEmit`.
  </done>
</task>

<task type="auto">
  <name>Build PortabilityView (.md/.txt Export &amp; Read-Only Snapshot Import)</name>
  <files>
    src/components/PortabilityView.tsx
  </files>
  <action>
    Create `src/components/PortabilityView.tsx`:
    - Props: `bundle`, `isSnapshotReadOnly`, `onImportSnapshot(result: ImportedRegistryResult)`, `onExitSnapshot()`.
    - **Export Section**:
      - Format toggle (`Markdown (.md)` / `Plain Text (.txt)`), live preview `<pre>` block (computed via `useMemo` using `exportRegistryToMarkdown` / `exportRegistryToText`), **Download File** button (`Blob` + temporary anchor download `<projectId>-registry.md|.txt`), and **Copy Output** button with brief "Copied" feedback.
    - **Import Section**:
      - File input (`accept=".md,.txt,.json,text/markdown,text/plain"`) + paste `<textarea>` + **Parse Preview** button.
      - Displays parsed project summary (`name`, `id`, record counts across the 5 categories), parse mode badge (`exact v1` vs `parsed`), any `warnings`, or parse error banner.
      - Primary **Inspect in Graph (Read-Only)** button invoking `onImportSnapshot(parsed)` (and **Exit Imported Snapshot** button when `isSnapshotReadOnly` is active).
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/components/PortabilityView.tsx` compiles cleanly under `npx tsc --noEmit`.
  </done>
</task>

<task type="auto">
  <name>Add Inspector Agent Actions, Telemetry Reconcile Shortcut &amp; Workbench CSS</name>
  <files>
    src/components/NodeInspector.tsx
    src/components/TelemetryDrawer.tsx
    src/styles/workbench.css
  </files>
  <action>
    1. Update `src/components/NodeInspector.tsx`:
       - Add optional props `projectRootPath?: string | null` and `piRoot?: string | null`.
       - Inside the selected node view (right below `.ag-inspector-stats` or inside header actions strip), add a compact 3-button action bar using `src/lib/agentContext.ts`:
         - **Copy Context**: copies `buildCompactContextMarkdown(node, graph, healthSummary)` via `navigator.clipboard.writeText` with inline `Copied` state (reset after 1.6s, guarded for missing clipboard API).
         - **Copy `batch-get`**: copies `buildBatchGetCommand(node, graph, piRoot)` with inline `Copied` feedback.
         - **Open in IDE**: anchor/button using `buildIdeFileUri(projectRootPath, primaryFile)` (rendered disabled with tooltip if `node.category === 'external'` or `buildIdeFileUri` returns `null`).
    2. Update `src/components/TelemetryDrawer.tsx`:
       - Add optional `onOpenReconcile?: () => void` prop and render a subtle **Reconcile…** button alongside `Check Drift` / `Sync Incremental` on the Issues Queue tab so developers can jump straight to full reconciliation from health telemetry.
    3. Update `src/styles/workbench.css`:
       - Add concise, low-specificity `.ag-*` layout and modal rules for `BackupRollbackView`, `PortabilityView`, the NodeInspector quick-action bar, and the TopBar snapshot indicator using only existing `--bg-*`, `--border-*`, `--text-*`, `--accent-purple`, and `--status-*` tokens from `tokens.css`.
  </action>
  <verify>
    npx tsc --noEmit && npm run build
  </verify>
  <done>
    `NodeInspector.tsx`, `TelemetryDrawer.tsx`, and `workbench.css` compile and `npm run build` completes with zero errors.
  </done>
</task>

## Success Criteria
- [ ] `BackupRollbackView.tsx`, `PortabilityView.tsx`, `NodeInspector.tsx`, `TelemetryDrawer.tsx`, and `workbench.css` compile cleanly (`npx tsc --noEmit` + `npm run build`).
- [ ] UI uses `.gsd/DESIGN.md` matte obsidian/charcoal palette with restrained `#8b5cf6` purple accent and zero gradient/blur clutter.
