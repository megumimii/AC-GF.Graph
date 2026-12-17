---
phase: 3
plan: 4
wave: 3
depends_on:
  - 2
gap_closure: false
files_modified:
  - src/components/LensBar.tsx
  - src/components/BlastRadiusPanel.tsx
  - src/components/CssCascadePanel.tsx
  - src/components/TelemetryDrawer.tsx
autonomous: true

must_haves:
  truths:
    - "LensBar provides mutually exclusive switching across Architecture, Blast Radius, CSS Cascade, and Health lenses plus inline contextual summary and Health Validate/Sync actions without overlapping CanvasToolbar"
    - "BlastRadiusPanel interactively controls direction (Reverse/Forward/Both), hop depth (1/2/3/All), shows tabular-nums direct/transitive counts and category breakdown, and navigates to any impacted node on click"
    - "CssCascadePanel lets users inspect Stylesheets, CSS Variables, Selectors, and Override/Collision items (distinguishing explicit vs inferred matches) and drives the graph highlight overlay on selection"
    - "TelemetryDrawer hosts both the filterable Issues Queue tab (with Validate, Sync Incremental, and click-to-focus node navigation) and the live Operations Log tab (showing backups/operations.log status dots, project scope toggle, and expandable modified_files)"
  artifacts:
    - "src/components/LensBar.tsx"
    - "src/components/BlastRadiusPanel.tsx"
    - "src/components/CssCascadePanel.tsx"
    - "src/components/TelemetryDrawer.tsx"
  key_links:
    - "BlastRadiusPanel consumes BlastRadiusResult from src/lib/blastRadius.ts; CssCascadePanel consumes CssCascadeAnalysis from src/lib/cssCascade.ts; TelemetryDrawer consumes HealthTelemetryResult from src/lib/healthOverlay.ts and OperationLogEntry[] from src/types/telemetry.ts"
---

# Plan 3.4: Diagnostic Lens Bar, Floating Explorer Panels & Unified Bottom Telemetry Drawer

## Objective
Build the four focused Phase 3 UI components (`LensBar.tsx`, `BlastRadiusPanel.tsx`, `CssCascadePanel.tsx`, and `TelemetryDrawer.tsx`) aligned with `.gsd/DESIGN.md` Obsidian Telemetry Workbench aesthetics (`Operate` mode, `#0e1014`/`#14161b`/`#1a1d24`, `1px solid #252832` hairlines, `<8%` `#8b5cf6` focal accent, semantic status dots, `tabular-nums`).

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/DESIGN.md
- .gsd/phases/3/RESEARCH.md
- src/types/registry.ts
- src/types/telemetry.ts
- src/lib/blastRadius.ts
- src/lib/cssCascade.ts
- src/lib/healthOverlay.ts
- src/lib/graphLayout.ts

## Tasks

<task type="auto">
  <name>Build LensBar &amp; Floating BlastRadiusPanel Components</name>
  <files>
    src/components/LensBar.tsx
    src/components/BlastRadiusPanel.tsx
  </files>
  <action>
    Create the slim graph-stage `LensBar` switcher and the floating top-right `BlastRadiusPanel` explorer.

    Steps:
    1. Create `src/components/LensBar.tsx`:
       - Props: `lensMode: GraphLensMode`, `onChangeLens: (mode: GraphLensMode) => void`, `healthCounts: HealthCounts | null`, `isValidating: boolean`, `isScanning: boolean`, `isValidationStale: boolean`, `onValidate: () => void`, `onIncrementalScan: () => void`, `onOpenIssuesQueue: () => void`.
       - Render a slim `38px` bar (`className="ag-lens-bar"`, role="region" aria-label="Diagnostic lenses") housing the 4 mutually exclusive segmented pills (`Architecture`, `Blast Radius`, `CSS Cascade`, `Health`) — only the active lens pill gets `data-active="true"` (subtle purple tint/border).
       - On the right side of the bar:
         - When `lensMode === 'health'`: render compact semantic legend pills (`#ef4444` missing, `#f59e0b` stale, `#64748b` orphan, `#22c55e` valid) with `tabular-nums` counts, optional `"Stale"` badge if `isValidationStale`, plus `Validate` button and `Sync Incremental` button.
         - Otherwise when `healthCounts` has errors/warnings/unregistered > 0: show a subtle clickable status pill opening the Issues Queue.
    2. Create `src/components/BlastRadiusPanel.tsx`:
       - Props: `rootNode: GraphNode | null`, `nodeLookup: ReadonlyMap<string, GraphNode>`, `result: BlastRadiusResult | null`, `direction: BlastDirection`, `maxHops: BlastMaxHops`, `onChangeDirection: (d: BlastDirection) => void`, `onChangeMaxHops: (h: BlastMaxHops) => void`, `onInspectNode: (nodeId: string) => void`, `onPivotRoot: (nodeId: string) => void`, `onClose: () => void`.
       - Render a compact collapsible floating card (`className="ag-lens-panel"`) anchored top-right inside `.ag-canvas-wrap` with a collapse/expand toggle so narrow viewports never feel crowded.
       - If `!rootNode` or `!result`, render calm guidance: *"Select any circular node on the graph or via Ctrl+K to trace its blast radius."*
       - When active:
         - Header showing root circular category dot + `rootNode.label` + close (`×`) button returning to `architecture` lens.
         - Segmented `Direction` toggle (`Reverse`, `Forward`, `Both`) with clear `title` tooltips (`Reverse: what depends on this node`, `Forward: what this node uses`, `Both`).
         - Segmented `Depth` toggle (`1`, `2`, `3`, `All`).
         - 3-cell `tabular-nums` summary strip (`Direct`, `Transitive`, `Impact %`).
         - Compact category breakdown chips (circular dot + count for categories with `> 0`) and scrollable hop-grouped clickable node rows (`Hop 1 — Direct`, `Hop 2+ — Transitive`): clicking a node row calls `onInspectNode(id)` (selects in Inspector + centers camera without resetting the current Blast Radius root), while an adjacent compact `"Root"` action button calls `onPivotRoot(id)` to re-anchor the blast trace on that node.

    AVOID: Purple background washes across non-active lens buttons or bloating `CanvasToolbar.tsx`.
    USE: Semantic CSS class names (`ag-lens-bar`, `ag-lens-panel`, `ag-seg-group`, `ag-seg-btn`) matching `.gsd/DESIGN.md` Operate mode.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/components/LensBar.tsx` and `src/components/BlastRadiusPanel.tsx` compile cleanly with `npx tsc --noEmit`.
  </done>
</task>

<task type="auto">
  <name>Build Floating CssCascadePanel Component</name>
  <files>
    src/components/CssCascadePanel.tsx
  </files>
  <action>
    Create the floating top-right `CssCascadePanel` explorer driven by `CssCascadeAnalysis` from `src/lib/cssCascade.ts`.

    Steps:
    1. In `src/components/CssCascadePanel.tsx`:
       - Props: `analysis: CssCascadeAnalysis`, `selection: CssCascadeSelection`, `nodeLookup: ReadonlyMap<string, GraphNode>`, `onChangeSelection: (next: CssCascadeSelection) => void`, `onNavigateNode: (nodeId: string) => void`, `onClose: () => void`.
       - Compact floating card (`className="ag-lens-panel"`) with header (`CSS Cascade`, collapse toggle, `×` close button) and an inline search input (`Filter tokens, selectors, files…`).
       - 4 sub-tabs: `Stylesheets`, `Variables`, `Selectors`, `Overrides` with `tabular-nums` counts.
       - Add `"All Stylesheets"` reset pill when `selection.kind !== 'all'`.
       - **Stylesheets tab**: list each `CssStylesheetProfile` with methodology badge (`tokens`, `css`, etc.), explicit count vs inferred count pill (`explicit` / `inferred` so global CSS inference is transparent), click to select `{ kind: 'stylesheet', stylesheetId }`, plus clickable affected node chips below the active stylesheet calling `onNavigateNode(id)`.
       - **Variables tab**: list `CssVariableEntry` rows (`--accent-purple`, etc.) with stylesheet count & consumer count; clicking selects `{ kind: 'variable', variable }`.
       - **Selectors tab**: list `CssSelectorEntry` rows (`.ag-btn`, etc.) with matched consumer count; clicking selects `{ kind: 'selector', selector }`.
       - **Overrides tab**: list `CssOverrideEntry` items clearly badge-coded: `explicit_override` & `selector_collision` in amber (`--status-stale`), `shared_variable` in neutral muted slate (`--text-secondary`) so design-token reuse is informative without false alarm; clicking selects `{ kind: 'override', id }`.
       - Empty-state when `analysis.stylesheets.length === 0`: *"No stylesheet records registered for this project."*

    AVOID: Mixing `shared_variable` warnings visually with destructive error badges, or hiding inferred vs explicit provenance.
    USE: Clean semantic tab strips, monospace CSS tokens, and clickable node chips.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/components/CssCascadePanel.tsx` compiles cleanly with `npx tsc --noEmit`.
  </done>
</task>

<task type="auto">
  <name>Build Unified Bottom TelemetryDrawer (Issues Queue &amp; Live Operations Log)</name>
  <files>
    src/components/TelemetryDrawer.tsx
  </files>
  <action>
    Create the unified collapsible bottom drawer hosting the **Issues Queue** tab and the live **Operations Log** tab per `RESEARCH.md` and `.gsd/DESIGN.md`.

    Steps:
    1. In `src/components/TelemetryDrawer.tsx`:
       - Export `TelemetryTab = 'issues' | 'operations'`.
       - Props:
         - `isOpen: boolean`
         - `activeTab: TelemetryTab`
         - `onChangeTab: (tab: TelemetryTab) => void`
         - `onClose: () => void`
         - `activeProjectId: string | null`
         - `health: HealthTelemetryResult`
         - `validationReport: ValidationReport | null`
         - `driftReport: DriftScanReport | null`
         - `isValidating: boolean`
         - `isScanning: boolean`
         - `validationError: string | null`
         - `onRunValidate: () => void`
         - `onRunDriftCheck: () => void`
         - `onRunIncrementalScan: () => void`
         - `onNavigateNode: (nodeId: string) => void`
         - `operations: OperationLogEntry[]`
         - `isLoadingOperations: boolean`
         - `operationsError: string | null`
         - `operationsScope: 'project' | 'all'`
         - `onChangeOperationsScope: (scope: 'project' | 'all') => void`
         - `onRefreshOperations: () => void`
       - Return `null` when `!isOpen`.
       - Render `<section className="ag-telemetry-drawer" aria-label="Telemetry & Operations Drawer">` with:
         - Header bar (`ag-drawer-header`):
           - Tab buttons: `Issues Queue` (with `tabular-nums` count badge) and `Operations Log` (with entry count).
           - Tab-specific action controls on the right:
             - On `issues`: `Validate` button (read-only), `Check Drift` button (read-only `--incremental --dry-run`), and `Sync Incremental` button (mutating `--incremental`, disabled while scanning, shows spinner/text `Syncing…`). Plus subtle last-checked timestamp (`checkedAt`).
             - On `operations`: Scope segmented control (`Active Project` / `All Projects`) and `Refresh` button.
           - Close (`×`) icon button.
         - **Issues Queue body**:
           - Filter chips (`All`, `Errors`, `Stale/Drift`, `Orphans`, `Unregistered`) with `tabular-nums` counts.
           - If `validationError` is non-null, render crisp inline alert strip.
           - List rows (`ag-issue-row`): severity dot (`#ef4444` error, `#f59e0b` warning, `#64748b` orphan), monospace `code` badge, `source` tag (`static` / `validator` / `drift` / `orphan`), target `nodeId` or `filePath`, human-readable `message`, and for rows with `nodeId !== null`, clickable row/button `"Locate"` invoking `onNavigateNode(item.nodeId)` (for `unregistered` files with `nodeId === null`, show monospace `filePath` and a clean `"unregistered"` tag instead of a broken link).
           - Clean healthy empty-state when filtered/all issues === 0 (`All checks clean` with green `#22c55e` dot).
         - **Operations Log body**:
           - Scrollable chronological feed (newest-first) from `backups/operations.log`:
             - Each entry shows formatted local/ISO timestamp (`tabular-nums`), status dot (`COMMITTED` `#22c55e`, `ROLLED_BACK` `#f59e0b`, `FAILED` `#ef4444`), monospace `operation` pill, `project` label (when `all` scope or always), `details` string, and expandable `<details>` showing `modified_files` array if non-empty.
           - Calm empty-state when `operations.length === 0` (*No entries recorded in backups/operations.log yet.*).

    AVOID: Putting nested heavy cards inside rows or overlapping the graph controls by floating over bottom-right.
    USE: Docked bottom flex panel with crisp `1px` hairlines, tabular-nums counters, and keyboard-accessible buttons.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/components/TelemetryDrawer.tsx` compiles cleanly with `npx tsc --noEmit` and zero TypeScript warnings.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `npx tsc --noEmit` exits 0
- [ ] All four components (`LensBar`, `BlastRadiusPanel`, `CssCascadePanel`, `TelemetryDrawer`) use `.gsd/DESIGN.md` semantic statuses and restrained purple exclusively on active selections
- [ ] `TelemetryDrawer` distinguishes read-only `Validate` / `Check Drift` actions from mutating `Sync Incremental`

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
