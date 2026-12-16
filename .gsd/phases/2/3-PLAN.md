---
phase: 2
plan: 3
wave: 3
depends_on:
  - 2
files_modified:
  - src/lib/inspectorProjection.ts
  - src/lib/__tests__/inspectorProjection.test.ts
  - src/components/NodeInspector.tsx
  - src/components/SideRail.tsx
  - src/App.tsx
  - src/styles/workbench.css
autonomous: true

must_haves:
  truths:
    - "Node Inspector renders progressive Levels 1-4 (Overview, Interface, Relationships, Metadata/Raw JSON) for every node category including external dependencies"
    - "Clicking any incoming or outgoing relationship chip in the Inspector selects that node and pans the Sigma camera to it"
    - "3-pane Obsidian Telemetry Workbench (TopBar + 52px SideRail + GraphCanvas/ProjectOverview + collapsible 340px NodeInspector) renders cleanly in dark grayscale/black with restrained purple accents and passes typecheck, build, and Vitest suite"
  artifacts:
    - "src/lib/inspectorProjection.ts and src/lib/__tests__/inspectorProjection.test.ts"
    - "src/components/NodeInspector.tsx and src/components/SideRail.tsx"
    - "Updated src/App.tsx and src/styles/workbench.css"
---

# Plan 2.3: Level 1–4 Progressive Node Inspector, 3-Pane Obsidian Workbench & Live Verification

<objective>
Build the Level 1–4 Progressive Node Inspector drawer, the slim `52px` left navigation `SideRail`, and wire the full 3-pane Obsidian Telemetry Workbench (`TopBar` + `SideRail` + `GraphCanvas`/`CanvasToolbar`/`ProjectOverview` + `NodeInspector`) in `src/App.tsx` and `src/styles/workbench.css`.

Purpose: Complete Phase 2 by connecting the scalable circular-node WebGL canvas to the progressive inspector, keyboard/search navigation, and dark grayscale + restrained purple workbench shell.
Output: `inspectorProjection.ts` + tests, `NodeInspector.tsx`, `SideRail.tsx`, integrated `App.tsx`, and complete `workbench.css`.
</objective>

<context>
Load for context:
- .gsd/SPEC.md
- .gsd/DESIGN.md
- .gsd/phases/2/RESEARCH.md
- src/types/registry.ts
- src/components/TopBar.tsx
- src/components/ProjectOverview.tsx
- src/components/GraphCanvas.tsx
- src/components/CanvasToolbar.tsx
- src/App.tsx
- src/styles/workbench.css
</context>

<tasks>

<task type="auto">
  <name>Create Level 1–4 Inspector projection helper &amp; behavioral tests</name>
  <files>
    src/lib/inspectorProjection.ts
    src/lib/__tests__/inspectorProjection.test.ts
  </files>
  <action>
    Build a pure projection helper that transforms any `GraphNode` + `NormalizedGraph` into structured Level 1–4 view models, plus Vitest tests covering every registry category and sparse edge cases.

    Steps:
    1. In `src/lib/inspectorProjection.ts`, export `projectNodeInspector(node: GraphNode, graph: NormalizedGraph)` returning:
       - `level1`: `{ id, label, category, fileLocation, relevantFiles, description, fileStatus, autoDiscovered }`
       - `level2`: `{ props: Array<{ key: string; value: string }>; apiEndpoints: string[]; databaseEntities: string[]; functionalityType: string | null; cssSelectors: string[]; cssVariables: string[]; cssClasses: string[]; stylingMethodology: string | null; potentialOverrides: string[]; assetType: string | null; packageName: string | null; hasAny: boolean }`
       - `level3`: `{ incoming: InspectorRelation[]; outgoing: InspectorRelation[]; issues: RegistryDiagnostic[] }` where `InspectorRelation = { nodeId: string; label: string; category: NodeCategory; kind: EdgeKind }`, resolved from `graph.edges` + `graph.nodes` and sorted deterministically.
       - `level4`: `{ implementationNotes: string; fileHash: string | null; fileHashes: Record<string, string>; rawJson: string }`.
    2. In `src/lib/__tests__/inspectorProjection.test.ts`, test:
       - Component record with `props` object, `css_classes`, `css_variables`, incoming `pages_using_it` edge, and outgoing `functionalities_used` edge.
       - Functionality record with `api_endpoints`, `database_entities`, `relevant_files`, and `file_hashes`.
       - Stylesheet record with `css_selectors`, `css_variables`, `potential_overrides`, `styling_methodology`.
       - External dependency node (`category: 'external'`, `packageName: 'react'`).
       - Negative/sparse case: minimal auto-discovered record with undefined optional arrays (`props`, `api_endpoints`, `css_variables` absent) returns empty arrays, `level2.hasAny === false`, and valid `rawJson` without throwing.

    AVOID: Duplicating category type-guard logic directly inside JSX.
    USE: Pure, strictly typed projection helper with exact Vitest coverage.
  </action>
  <verify>
    npx vitest run
  </verify>
  <done>
    All test cases in `src/lib/__tests__/inspectorProjection.test.ts` pass via `npx vitest run` with 0 failures.
  </done>
</task>

<task type="auto">
  <name>Build NodeInspector Drawer &amp; SideRail Navigation</name>
  <files>
    src/components/NodeInspector.tsx
    src/components/SideRail.tsx
  </files>
  <action>
    Implement the right-hand progressive Inspector drawer and slim left icon rail matching `.gsd/DESIGN.md` and Reference Frames 1, 2, 4.

    Steps:
    1. In `src/components/NodeInspector.tsx`:
       - Fixed `340px` `#14161b` panel with `1px solid #252832` left border and independent vertical scroll.
       - Empty-selection state (when `node === null`): calm centered obsidian panel showing quick tips (*Click a circular node to inspect Levels 1–4 · Double-click to Focus 1-hop · Press Ctrl+K to search*).
       - When a node is selected:
         - Header: circular category dot (`CATEGORY_HEX`), node `label`, category badge, `fileStatus` dot, **Focus** toggle button (toggles 1-hop Focus Mode on this node; purple accent only when active), and Close button (`×`).
         - Top 4-box stat strip (Reference Frame 1 style): `In`, `Out`, `Issues`, `Degree` with `tabular-nums`.
         - Collapsible `<details>` sections mirroring `ProjectIntelligence` Levels 1–4:
           - **L1 — Overview** (`open` by default): ID, `fileLocation` / `relevantFiles` in monospace, description, auto-discovered tag.
           - **L2 — Interface** (`open` when `level2.hasAny`): props key/value rows, API endpoints, DB entities, CSS variables/selectors/overrides, asset type, or package name.
           - **L3 — Relationships** (`open` by default): **Incoming** and **Outgoing** clickable chips (circular category dot + label + subtle edge kind) invoking `onNavigateNode(rel.nodeId)`; plus any `issues` affecting this node.
           - **L4 — Metadata &amp; Raw JSON** (collapsed by default): `implementationNotes`, `fileHash`/`fileHashes`, and formatted `<pre>` raw canonical JSON.
    2. In `src/components/SideRail.tsx`:
       - `52px` `#0e1014` vertical icon rail with `1px solid #252832` right border (Ref 1 &amp; 4).
       - Clean crisp SVG icon buttons for:
         - **Graph View** (`view === 'graph'`)
         - **Overview Telemetry** (`view === 'overview'`)
         - **Toggle Inspector** (`inspectorOpen`)
       - Active button gets subtle `--accent-purple-dim` fill + `2px` `--accent-purple` left indicator; inactive icons remain muted `--text-secondary` on dark gray.

    AVOID: Purple washes on inactive rail buttons, nested card-inside-card clutter, or unscrollable overflow inside the inspector.
    USE: Crisp `1px` hairlines, `tabular-nums`, circular category dots, and native `<details>` progressive disclosure.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/components/NodeInspector.tsx` and `src/components/SideRail.tsx` compile cleanly with `npx tsc --noEmit` (exit code 0).
  </done>
</task>

<task type="auto">
  <name>Wire 3-Pane Obsidian Telemetry Workbench in App.tsx &amp; workbench.css</name>
  <files>
    src/App.tsx
    src/styles/workbench.css
  </files>
  <action>
    Assemble the complete 3-pane workbench connecting `TopBar`, `SideRail`, `GraphCanvas`, `CanvasToolbar`, `ProjectOverview`, and `NodeInspector`.

    Steps:
    1. In `src/App.tsx`:
       - Manage workbench state: `activeView` (`'graph' | 'overview'`, default `'graph'`), `layoutMode` (`'tiered' | 'radial'`, default `'tiered'`), `hiddenCategories` (`Set<NodeCategory>`, default empty), `selectedNodeId`, `focusDepth` (`null | 1 | 2`, default `null`), and `inspectorOpen` (default `true` on desktop).
       - Reset `selectedNodeId` and `focusDepth` cleanly whenever `selectedProjectId` changes.
       - Wire `canvasRef = useRef<GraphCanvasHandle>(null)` so selecting a node from `CanvasToolbar` search OR clicking a relationship chip in `NodeInspector` sets `selectedNodeId`, opens `inspectorOpen`, switches to `'graph'` view if needed, and calls `canvasRef.current?.focusNode(nodeId)`.
       - Wire global `Escape` key handler: if `focusDepth !== null`, exit Focus Mode; else if `selectedNodeId !== null`, clear selection.
       - Render full-viewport height flex layout (`height: 100vh; overflow: hidden`) with `TopBar` at top and `.ag-workbench-body` (`SideRail` + center canvas/overview stage + collapsible `NodeInspector`) below. When 0 projects exist, render `ProjectOverview`'s empty state cleanly.
    2. In `src/styles/workbench.css`:
       - Add layout styles for `.ag-workbench-body`, `.ag-siderail`, `.ag-stage`, `.ag-canvas-wrap`, `.ag-canvas-toolbar` (top-left search + layer pills, bottom-right layout/focus/zoom controls), and `.ag-inspector` (`340px` right drawer, stat boxes, collapsible L1–L4 sections, relationship chips).
       - Enforce `.gsd/DESIGN.md` strictly: `#090a0c` canvas, `#0e1014` rail/topbar, `#14161b` inspector/floating pills, `#1a1d24` inputs/cards, `1px solid #252832` hairlines, zero SaaS gradients, purple `#8b5cf6` reserved exclusively for logo, active rail/focus indicator, selected circular node ring, and primary summary card.

    AVOID: Breaking Phase 1's empty-registry state, shutdown flow, or `ProjectOverview` layout.
    USE: Clean full-viewport flex geometry with responsive collapse for smaller widths.
  </action>
  <verify>
    npx tsc --noEmit
    npm run build
    npx vitest run
  </verify>
  <done>
    `npx tsc --noEmit`, `npm run build`, and `npx vitest run` all pass with zero errors and the full 3-pane circular-node workbench builds cleanly.
  </done>
</task>

</tasks>

<verification>
After all tasks complete, verify:
- [ ] `npx tsc --noEmit` exits 0
- [ ] `npm run build` exits 0
- [ ] `npx vitest run` passes all tests across Phases 1 and 2 (normalizer, bridge, graph engine 2,500-node benchmark, sigma reducers, inspector projection)
- [ ] All `.gsd/DESIGN.md` constraints verified (circular nodes only, obsidian/charcoal grayscale dominance, restrained purple accent)
</verification>

<success_criteria>
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Ready for independent Phase 2 verification (`/verify 2`)
</success_criteria>
