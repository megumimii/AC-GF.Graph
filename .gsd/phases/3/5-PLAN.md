---
phase: 3
plan: 5
wave: 4
depends_on:
  - 3
  - 4
gap_closure: false
files_modified:
  - src/components/TopBar.tsx
  - src/components/SideRail.tsx
  - src/components/NodeInspector.tsx
  - src/App.tsx
  - src/styles/workbench.css
autonomous: true

must_haves:
  truths:
    - "Real-time ProjectIntelligence registry or operations.log updates automatically refresh the active graph, telemetry counts, and Operations Log drawer via Vite WebSocket without resetting the Sigma camera or losing active layout/lens state"
    - "Users can switch across Architecture, Blast Radius, CSS Cascade, and Health lenses, jump from NodeInspector straight into Blast Radius for the selected node, inspect live node health badges, run read-only Validate / Check Drift, and execute Sync Incremental"
    - "All Phase 3 UI surfaces conform to .gsd/DESIGN.md (matte obsidian/charcoal #090a0c-#1a1d24, 1px #252832 hairlines, <8% #8b5cf6 purple accent, semantic green/amber/red/slate status dots, zero gradients or blur soup) and pass tsc, vite build, and full vitest suite"
  artifacts:
    - "Updated src/components/TopBar.tsx, src/components/SideRail.tsx, src/components/NodeInspector.tsx"
    - "Fully wired src/App.tsx and complete src/styles/workbench.css"
  key_links:
    - "App.tsx connects usePiLiveSync -> silent workspace/operations refresh, healthOverlay -> LensBar/GraphCanvas/NodeInspector/TelemetryDrawer, blastRadius & cssCascade -> GraphCanvas lensOverlay"
    - "NodeInspector header 'Blast Radius' button activates lensMode='blast-radius' for the selected node"
---

# Plan 3.5: Workbench Shell Integration, Live Telemetry Wiring & Obsidian Styling

## Objective
Integrate the Phase 3 live sync watcher hook, validation/drift/operations telemetry, `LensBar`, `BlastRadiusPanel`, `CssCascadePanel`, and `TelemetryDrawer` into `TopBar.tsx`, `SideRail.tsx`, `NodeInspector.tsx`, `App.tsx`, and `src/styles/workbench.css`, then run full typecheck, build, and Vitest verification.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/DESIGN.md
- .gsd/phases/3/RESEARCH.md
- src/components/TopBar.tsx
- src/components/SideRail.tsx
- src/components/NodeInspector.tsx
- src/components/LensBar.tsx
- src/components/BlastRadiusPanel.tsx
- src/components/CssCascadePanel.tsx
- src/components/TelemetryDrawer.tsx
- src/components/GraphCanvas.tsx
- src/hooks/usePiLiveSync.ts
- src/App.tsx
- src/styles/workbench.css

## Tasks

<task type="auto">
  <name>Enhance TopBar, SideRail &amp; NodeInspector with Live Telemetry &amp; Lens Quick Triggers</name>
  <files>
    src/components/TopBar.tsx
    src/components/SideRail.tsx
    src/components/NodeInspector.tsx
  </files>
  <action>
    Add minimal, high-signal telemetry and lens touchpoints to `TopBar`, `SideRail`, and `NodeInspector` without violating `.gsd/DESIGN.md` restraint.

    Steps:
    1. Update `src/components/TopBar.tsx`:
       - Accept optional/new props: `isLiveConnected: boolean`, `issueCountOverride?: number`, `hasErrors?: boolean`, `isValidating: boolean`, `onValidate: () => void`, `onOpenIssuesQueue: () => void`.
       - Replace the static `'Read-Only'` brand pill or pair it with a compact live-watch pill (`Live` with `#22c55e` dot when `isLiveConnected`, `Manual` with `#64748b` dot when disconnected).
       - Make the existing `issues` telemetry pill a crisp `<button type="button" className="ag-telemetry-pill ag-telemetry-pill-btn">` calling `onOpenIssuesQueue` and using `issueCountOverride ?? stats.issueCount`, colored red (`--status-missing`) when errors > 0, amber (`--status-stale`) when warnings/orphans > 0, else emerald (`--status-valid`).
       - Add a compact `Validate` button right before `Refresh` (disabled while validating/loading/shutting down or when no project is selected).
    2. Update `src/components/SideRail.tsx`:
       - Add bottom rail group (`margin-top: auto`) keeping strictly within the `52px` matte rail:
         - `Issues Queue` icon button (`telemetryTab === 'issues' && telemetryOpen` active highlight + compact numeric badge when `issueCount > 0`).
         - `Operations Log` icon button (`telemetryTab === 'operations' && telemetryOpen` active highlight + small purple/emerald dot when `hasUnreadOperations` is true).
    3. Update `src/components/NodeInspector.tsx`:
       - Accept optional props: `healthSummary?: NodeHealthSummary | null`, `onAnalyzeBlastRadius?: (nodeId: string) => void`, `isBlastRadiusActive?: boolean`.
       - In the header action group next to `Focus`, render a compact `"Blast"` / `"Blast Radius"` button calling `onAnalyzeBlastRadius(level1.id)` (highlighting with active purple class when `isBlastRadiusActive`).
       - In `.ag-inspector-badges`, if `healthSummary` is provided, render a live health badge (`missing` red, `stale` amber, `orphan` slate, `valid` green) alongside `fileStatus`, and merge `healthSummary.issues` cleanly into **L3 — Relationships** `Diagnostics` (deduplicated against static `level3.issues` by code/message, updating the top `Issues` stat box count if live health has additional errors/warnings!).

    AVOID: Cluttering `SideRail` beyond 52px or turning `TopBar` into a multi-row toolbar.
    USE: Existing `.ag-rail-btn`, `.ag-telemetry-pill`, and `.ag-inspector-focus-btn` styling patterns.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `TopBar.tsx`, `SideRail.tsx`, and `NodeInspector.tsx` compile cleanly under `npx tsc --noEmit`.
  </done>
</task>

<task type="auto">
  <name>Wire Live Sync, Lenses, Health/Drift &amp; TelemetryDrawer in App.tsx</name>
  <files>
    src/App.tsx
  </files>
  <action>
    Orchestrate real-time registry sync, on-demand/debounced Health & Drift checks, diagnostic lens state, and the bottom `TelemetryDrawer` inside `src/App.tsx`.

    Steps:
    1. Add Phase 3 state in `src/App.tsx`:
       - `lensMode: GraphLensMode` (default `'architecture'`), `blastRootNodeId: string | null` (synced when clicking a node on canvas, choosing via `Ctrl+K`, or clicking `"Blast Radius"` in `NodeInspector`; kept stable when inspecting impacted rows inside `BlastRadiusPanel` until explicitly pivoted via `onPivotRoot`), `blastDirection: BlastDirection` (`'reverse'`), `blastMaxHops: BlastMaxHops` (`'all'`), `cssSelection: CssCascadeSelection` (`{ kind: 'all' }`).
       - `validationReport: ValidationReport | null`, `driftReport: DriftScanReport | null`, `isValidating`, `isScanning`, `validationError`, `isValidationStale` (boolean marked `true` when `pi:registry-changed` fires for the active project until re-validated).
       - `telemetryOpen: boolean` (default `false`), `telemetryTab: TelemetryTab` (`'issues'`), `operations: OperationLogEntry[]`, `isLoadingOperations`, `operationsError`, `operationsScope: 'project' | 'all'` (default `'project'`), `hasUnreadOperations: boolean`.
    2. Implement `silentRefreshWorkspace` (used by `usePiLiveSync` when `pi:registry-changed` fires):
       - Re-fetches `fetchProjects()` and `fetchProjectRegistries(targetId)` without resetting `activeView`, `layoutMode`, `lensMode`, `telemetryOpen`, or `GraphCanvas` camera, preserving `selectedNodeId` and `blastRootNodeId` when those nodes remain in the updated bundle.
       - If `pi:registry-changed` touches `selectedProjectId`, mark `isValidationStale(true)`; and ONLY if `lensMode === 'health' || (telemetryOpen && telemetryTab === 'issues')`, schedule a debounced (`350ms`) read-only `runValidationAndDrift(selectedProjectId)` refresh (honoring Option 1 — never scanning target repo source files passively when Health/Issues UI is inactive!).
    3. Connect `usePiLiveSync`:
       - `onRegistryChanged`: trigger `silentRefreshWorkspace` + stale/debounced health refresh.
       - `onOperationsUpdated`: if `telemetryOpen && telemetryTab === 'operations'`, immediately refresh `loadOperations()`; otherwise set `hasUnreadOperations(true)`.
    4. Compute memoized diagnostics & overlays:
       - `healthTelemetry = useMemo(() => computeHealthTelemetry(normalizedGraph, validationReport, driftReport), ...)` (when `normalizedGraph` exists).
       - `blastResult = useMemo(() => lensMode === 'blast-radius' && blastRootNodeId ? computeBlastRadius(normalizedGraph.nodes, normalizedGraph.edges, blastRootNodeId, { direction: blastDirection, maxHops: blastMaxHops }) : null, ...)`
       - `cssAnalysis = useMemo(() => lensMode === 'css-cascade' ? analyzeCssCascade(normalizedGraph) : null, ...)`
       - `activeLensOverlay = useMemo(...)` selecting `buildBlastRadiusOverlay`, `buildCssCascadeOverlay`, `buildHealthLensOverlay`, or `null` for `'architecture'`.
       - Remember `Escape` handling: clear `focusDepth` first, else reset `lensMode` to `'architecture'` if non-default, else clear `selectedNodeId` (only when focus isn't inside an input).
       - Reset `validationReport`, `driftReport`, `validationError`, `isValidationStale`, `blastRootNodeId`, and `cssSelection` cleanly when `selectedProjectId` changes; load `operations` when opening the Operations Log tab or changing `operationsScope` / `selectedProjectId` while open.
    5. Render layout cleanly inside `.ag-stage`:
       - When `activeView === 'graph' && hasActiveGraph`: render `<LensBar ... />` above `<div className="ag-canvas-wrap">`, pass `lensOverlay={activeLensOverlay}` to `<GraphCanvas />`, and mount `<BlastRadiusPanel />` (when `lensMode === 'blast-radius'`) or `<CssCascadePanel />` (when `lensMode === 'css-cascade'`) inside `.ag-canvas-wrap`.
       - Render `<TelemetryDrawer ... />` as the bottom child inside `.ag-stage` (so `.ag-canvas-wrap` flexes smoothly above it and Sigma resizes cleanly without overlapping bottom-right zoom controls!).
       - Wire `NodeInspector` `"Blast Radius"` button (`onAnalyzeBlastRadius`) to set `blastRootNodeId`, switch `activeView` -> `'graph'`, `lensMode` -> `'blast-radius'`, and focus the node.

    AVOID: Triggering passive disk scans on initial load when Health/Issues UI is closed, mutating registries outside `triggerIncrementalScan`, or resetting Sigma camera during live registry refreshes.
    USE: Silent state updates, `requestSeqRef`-style sequence guards against stale async responses on rapid project switches, and flex geometry in `.ag-stage`.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/App.tsx` compiles cleanly under `npx tsc --noEmit` with zero unused variables or type errors.
  </done>
</task>

<task type="auto">
  <name>Add Obsidian Telemetry Workbench Phase 3 Styles &amp; Run Full Verification</name>
  <files>
    src/styles/workbench.css
  </files>
  <action>
    Add clean, restrained Obsidian Telemetry Workbench styles for all Phase 3 components in `src/styles/workbench.css`, strictly respecting `.gsd/DESIGN.md`, `anti-ui-slop`, and `impeccable` (`Operate` mode), and verify the entire build and test suite.

    Steps:
    1. In `src/styles/workbench.css`, style:
       - `.ag-siderail-bottom` (`margin-top: auto`) and compact `.ag-rail-badge` / `.ag-rail-live-dot`.
       - `.ag-telemetry-pill-btn` hover/focus states in `TopBar`.
       - `.ag-lens-bar` (`height: 38px`, `min-height: 38px`, `background-color: var(--bg-rail)`, `border-bottom: 1px solid var(--border-subtle)`, flex row with `.ag-seg-group` / `.ag-seg-btn` where `[data-active='true']` uses `--accent-purple-dim` + `--accent-purple-border`), plus compact health legend chips and action buttons.
       - `.ag-lens-panel` floating top-right panel (`position: absolute; top: 14px; right: 14px; width: min(304px, calc(100% - 28px)); max-height: calc(100% - 82px); background-color: var(--bg-panel); border: 1px solid var(--border-subtle); border-radius: 9px; display: flex; flex-direction: column; overflow: hidden; z-index: 12;`), plus responsive `@media (max-width: 1120px)` collapsing/positioning so it never crowds the top-left search box or bottom-right controls.
       - `.ag-telemetry-drawer` (`height: 244px; min-height: 180px; max-height: 44vh; flex-shrink: 0; background-color: var(--bg-panel); border-top: 1px solid var(--border-subtle); display: flex; flex-direction: column; z-index: 14;`), `.ag-drawer-header`, `.ag-drawer-tabs`, `.ag-drawer-body`, `.ag-issue-row`, `.ag-ops-row`, expandable `.ag-ops-files`, and semantic status pills (`--status-valid`, `--status-stale`, `--status-missing`, `--status-virtual`).
       - `.ag-inspector-health-badge` and `.ag-inspector-blast-btn` styles in `NodeInspector`.
    2. Audit CSS carefully against `.gsd/DESIGN.md` bans:
       - ZERO `linear-gradient` / `radial-gradient` washes, ZERO `backdrop-filter: blur(...)`, ZERO neon glows, ZERO rectangular graph nodes, purple (`#8b5cf6`) reserved strictly for active lens/tab/focus states and primary markers.
    3. Run full static and test verification: `npx tsc --noEmit`, `npm run build`, and `npx vitest run`.

    AVOID: Using glassmorphism `backdrop-filter`, gradients, heavy drop shadows, or oversized purple fills.
    USE: Matte obsidian surfaces (`#0e1014`, `#14161b`, `#1a1d24`), crisp `1px solid #252832` hairlines, `tabular-nums`, and high-contrast typography.
  </action>
  <verify>
    npx tsc --noEmit
    npm run build
    npx vitest run
  </verify>
  <done>
    `npx tsc --noEmit` exits 0, `npm run build` exits 0, and `npx vitest run` passes all Phase 1, Phase 2, and Phase 3 test suites with 0 failures.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `npx tsc --noEmit` exits 0
- [ ] `npm run build` exits 0
- [ ] `npx vitest run` passes every test suite with 0 failures
- [ ] Real-time WebSocket refreshes update graph & Operations Log without resetting camera position or losing active view/layout
- [ ] UI adheres strictly to `.gsd/DESIGN.md` (`#090a0c`–`#1a1d24`, `<8%` `#8b5cf6`, circular nodes, semantic health colors, zero gradients/blur)

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Ready for Phase 3 independent verification (`/verify 3`)
