---
phase: 2
plan: 2
wave: 2
depends_on:
  - 1
files_modified:
  - src/lib/sigmaRenderers.ts
  - src/components/GraphCanvas.tsx
  - src/components/CanvasToolbar.tsx
  - src/lib/__tests__/sigmaReducers.test.ts
autonomous: true

must_haves:
  truths:
    - "WebGL Sigma.js canvas renders strictly circular nodes with crisp off-white labels and dark charcoal + purple-ring hover pills on #090a0c"
    - "Layer category toggles, Focus Mode (1-hop / 2-hop), hover/selection purple highlighting, and camera controls (Zoom +, Zoom -, Fit, Animate to Node) operate via Sigma reducers without mutating canonical graph data"
    - "Floating debounced Ctrl+K search supports keyboard navigation (ArrowUp/ArrowDown/Enter/Escape) and selects/focuses the chosen circular node"
  artifacts:
    - "src/lib/sigmaRenderers.ts (custom dark label/hover renderers + pure reducer helpers)"
    - "src/components/GraphCanvas.tsx and src/components/CanvasToolbar.tsx"
    - "src/lib/__tests__/sigmaReducers.test.ts passing reducer state tests"
---

# Plan 2.2: Circular-Node WebGL GraphCanvas, Dark Sigma Renderers & Floating Search/Controls Toolbar

<objective>
Build the circular-node WebGL Sigma.js v3 renderer component with custom dark-mode label/hover Canvas drawing functions, pure testable node/edge reducers, and the floating `Ctrl+K` debounced search + layer/layout/camera toolbar matching `.gsd/DESIGN.md`.

Purpose: Deliver the interactive high-scale circular graph engine and floating controls cleanly decoupled from the surrounding 3-pane shell.
Output: `src/lib/sigmaRenderers.ts`, `src/components/GraphCanvas.tsx`, `src/components/CanvasToolbar.tsx`, and `src/lib/__tests__/sigmaReducers.test.ts`.
</objective>

<context>
Load for context:
- .gsd/SPEC.md
- .gsd/DESIGN.md
- .gsd/phases/2/RESEARCH.md
- src/types/registry.ts
- src/lib/graphLayout.ts
- src/lib/graphQuery.ts
</context>

<tasks>

<task type="auto">
  <name>Implement dark-mode circular Sigma renderers, pure reducer functions &amp; GraphCanvas</name>
  <files>
    src/lib/sigmaRenderers.ts
    src/components/GraphCanvas.tsx
  </files>
  <action>
    Implement custom Sigma v3 dark-mode circular renderers, pure reducer functions, and the imperative WebGL `GraphCanvas` React component.

    Steps:
    1. In `src/lib/sigmaRenderers.ts`:
       - Export `GraphVisualState`: `{ hiddenCategories: ReadonlySet<NodeCategory>; selectedNodeId: string | null; hoveredNodeId: string | null; activeNeighbors: ReadonlySet<string> | null; focusNodeIds: ReadonlySet<string> | null; focusEdgeIds: ReadonlySet<string> | null }`.
       - Export pure `reduceNodeAttributes(nodeId, data, state)` returning modified `Partial<NodeDisplayData>`:
         - If `state.hiddenCategories.has(data.category)` → `{ ...data, hidden: true }`.
         - If `state.focusNodeIds && !state.focusNodeIds.has(nodeId)` → `{ ...data, hidden: true }` (cleanly isolates Focus Mode neighborhood).
         - If `nodeId === state.selectedNodeId` → `{ ...data, color: '#8b5cf6', highlighted: true, forceLabel: true, zIndex: 2 }`.
         - Else if `nodeId === state.hoveredNodeId` → `{ ...data, highlighted: true, forceLabel: true, zIndex: 2 }`.
         - Else if `(state.hoveredNodeId || state.selectedNodeId) && state.activeNeighbors && !state.activeNeighbors.has(nodeId)` → dim non-neighbors (`color: '#222630'`, `label: ''`, `zIndex: 0`).
         - Otherwise preserve canonical circular category color and `hidden: false`.
       - Export pure `reduceEdgeAttributes(edgeId, data, source, target, sourceCategory, targetCategory, state)`:
         - Hide edge if either endpoint category is hidden or if `state.focusEdgeIds && !state.focusEdgeIds.has(edgeId)`.
         - Brighten edges touching `selectedNodeId` or `hoveredNodeId` (`color: '#8b5cf6'`, `size: 2`, `zIndex: 2`), dim unrelated edges (`color: '#181b22'`, `size: 0.7`) when a node is active.
       - Export `drawDarkNodeLabel(context, data, settings)` rendering crisp `#f1f3f7` sans-serif text to the right of the circular node (never black-on-black).
       - Export `drawDarkNodeHover(context, data, settings)` drawing a `#8b5cf6` circular selection/hover ring around `(data.x, data.y)` + a matte charcoal `#14161b` rounded label pill with `1px solid #323644` border and `#f1f3f7` text.
    2. In `src/components/GraphCanvas.tsx`:
       - Export `GraphCanvasHandle` (`zoomIn`, `zoomOut`, `fitView`, `focusNode(nodeId: string)`).
       - Accept `normalizedGraph`, `layoutMode`, `hiddenCategories`, `selectedNodeId`, `focusDepth` (`null | 1 | 2`), `onSelectNode`, `onToggleFocusNode`.
       - Build/update `MultiDirectedGraph` via `buildGraphologyGraph` / `applyLayoutToGraph`, mount `new Sigma(graph, containerRef.current, { defaultNodeType: 'circle', defaultEdgeType: 'arrow', renderLabels: true, labelRenderedSizeThreshold: 8, labelDensity: 0.07, labelGridCellSize: 120, zIndex: true, defaultDrawNodeLabel: drawDarkNodeLabel, defaultDrawNodeHover: drawDarkNodeHover, allowInvalidContainer: true })`.
       - Wire `clickNode`, `doubleClickNode` (toggles 1-hop Focus Mode), `enterNode`, `leaveNode`, `clickStage` (clears selection).
       - Update `nodeReducer` & `edgeReducer` via `sigma.setSetting(...)` + `sigma.refresh({ skipIndexation: true })` whenever visual state changes.
       - Implement `focusNode(nodeId)` via `renderer.getNodeDisplayData(nodeId)` + `renderer.getCamera().animate({ x, y, ratio: 0.35 }, { duration: 280 })`.
       - Always call `renderer.kill()` on unmount or graph replacement.

    AVOID: Mutating canonical `NormalizedGraph` objects, leaving Sigma instances unkilled on unmount, or rendering rectangular nodes.
    USE: WebGL circular `defaultNodeType: 'circle'`, Sigma reducers, and dark-mode custom canvas label/hover functions.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/lib/sigmaRenderers.ts` and `src/components/GraphCanvas.tsx` compile cleanly with `npx tsc --noEmit` (exit code 0).
  </done>
</task>

<task type="auto">
  <name>Build floating debounced Ctrl+K Search, Layer Toggles &amp; Canvas Controls</name>
  <files>
    src/components/CanvasToolbar.tsx
  </files>
  <action>
    Create the floating canvas overlay controls matching Reference Frame 1 and `.gsd/DESIGN.md`.

    Steps:
    1. Top-left floating bar (`#14161b`, `1px solid #252832`):
       - Debounced (`150ms`) search input calling `searchGraphNodes(nodes, debouncedQuery, 12)`.
       - Register global `keydown` listener for `Ctrl+K` / `Cmd+K` to focus and select the search input; support `ArrowDown`, `ArrowUp`, `Enter` (select + focus matched circular node + close dropdown), and `Escape` (clear/blur).
       - Dropdown items display circular category dot (`CATEGORY_HEX`), node label, category tag, and muted `fileLocation` / first `relevantFiles` path.
       - Below/beside search: compact Category Layer Toggle chips (`Pages`, `Components`, `Functionalities`, `Stylesheets`, `Assets`, `External`) with circular color dots and `tabular-nums` counts; clicking toggles visibility in `hiddenCategories`.
    2. Bottom-right floating control strip (`#14161b`, `1px solid #252832`):
       - Segmented Layout toggle (`Tiered` | `Radial`).
       - Segmented Focus Depth toggle (`All` | `1-hop` | `2-hop`, disabled with helpful title when no node is selected; active focus uses subtle purple `--accent-purple-dim` + `--accent-purple-border`).
       - Camera buttons: `Zoom In (+)`, `Zoom Out (−)`, and `Fit View`.

    AVOID: Blocking pointer events across the empty middle of the canvas (use `pointer-events: none` on overlay wrappers and `pointer-events: auto` only on the compact control pills) or overusing purple across unselected buttons.
    USE: Debounced search, accessible ARIA attributes (`role="listbox"`, `aria-pressed`), and restrained obsidian/gray surfaces.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/components/CanvasToolbar.tsx` compiles cleanly with `npx tsc --noEmit` (exit code 0).
  </done>
</task>

<task type="auto">
  <name>Write unit tests for Sigma node/edge reducer states</name>
  <files>
    src/lib/__tests__/sigmaReducers.test.ts
  </files>
  <action>
    Write focused Vitest behavioral tests exercising `reduceNodeAttributes` and `reduceEdgeAttributes` directly.

    Steps:
    1. Test hidden category filtering: when `'external'` is in `hiddenCategories`, external nodes return `hidden: true`, internal nodes stay visible (`hidden: false`), and edges connected to external nodes return `hidden: true`.
    2. Test selected node purple highlight: when `selectedNodeId === 'Navbar'`, `'Navbar'` receives `color: '#8b5cf6'`, `highlighted: true`, `forceLabel: true`, `zIndex: 2`; non-neighbor nodes dim to `'#222630'` with `label: ''`; edges touching `'Navbar'` highlight in `'#8b5cf6'`.
    3. Test Focus Mode isolation: when `focusNodeIds = new Set(['HomePage', 'Navbar'])` and `focusEdgeIds = new Set(['e1'])`, `'HomePage'` and `'Navbar'` remain visible while unrelated node `'Footer'` returns `hidden: true`, and unrelated edge `'e2'` returns `hidden: true`.
    4. Negative/default case: when no category is hidden and no selection/hover/focus is active, nodes keep their canonical category color and `hidden` is `false`.

    AVOID: Mocking WebGL/DOM canvas context just to test pure reducer logic.
    USE: Direct pure-function assertions on `reduceNodeAttributes` and `reduceEdgeAttributes`.
  </action>
  <verify>
    npx vitest run
  </verify>
  <done>
    All tests in `src/lib/__tests__/sigmaReducers.test.ts` and prior suites pass via `npx vitest run`.
  </done>
</task>

</tasks>

<verification>
After all tasks complete, verify:
- [ ] `npx tsc --noEmit` passes
- [ ] `npx vitest run` passes all reducer, engine, normalizer, and bridge tests
</verification>

<success_criteria>
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Circular WebGL canvas and floating controls ready for Plan 2.3 workbench wiring
</success_criteria>
