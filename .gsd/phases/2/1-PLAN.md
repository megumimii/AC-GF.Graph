---
phase: 2
plan: 1
wave: 1
depends_on: []
files_modified:
  - package.json
  - src/styles/workbench.css
  - src/main.tsx
  - src/App.tsx
  - src/lib/graphLayout.ts
  - src/lib/graphQuery.ts
  - src/lib/__tests__/graphEngine.test.ts
autonomous: true

must_haves:
  truths:
    - "`sigma` and `graphology` install cleanly alongside React 19 + Vite 8 with zero peer conflicts and `npm run build` passes"
    - "Deterministic `tiered` and `radial` layouts assign finite, non-overlapping circular-node coordinates to a 2,500-node / 5,000-edge synthetic graph in under 500ms"
    - "Neighborhood BFS (`1-hop` / `2-hop`) and multi-field node search (`id`, `label`, `fileLocation`, `props`, `api_endpoints`, `css_variables`) work accurately including negative/empty cases"
  artifacts:
    - "src/styles/workbench.css extracted cleanly from src/App.tsx"
    - "src/lib/graphLayout.ts and src/lib/graphQuery.ts"
    - "src/lib/__tests__/graphEngine.test.ts passing scale + behavioral tests"
---

# Plan 2.1: Sigma/Graphology Setup, CSS Extraction & High-Scale Layout/Query Engine

<objective>
Install `sigma` and `graphology` directly (avoiding React 19 wrapper peer conflicts), extract Phase 1's inline stylesheet into `src/styles/workbench.css`, and build the pure TypeScript high-scale circular-node layout builder (`tiered` & `radial`), Focus Mode neighborhood BFS, and multi-field search engine verified against a 2,500-node synthetic benchmark.

Purpose: Establish the high-scale data/layout/query engine before mounting the WebGL canvas in Plan 2.2 and the 3-pane workbench UI in Plan 2.3.
Output: `sigma` + `graphology` installed, `src/styles/workbench.css`, `src/lib/graphLayout.ts`, `src/lib/graphQuery.ts`, and passing benchmark + behavioral Vitest suite.
</objective>

<context>
Load for context:
- .gsd/SPEC.md
- .gsd/DESIGN.md
- .gsd/phases/2/RESEARCH.md
- package.json
- src/types/registry.ts
- src/styles/tokens.css
- src/App.tsx
</context>

<tasks>

<task type="auto">
  <name>Install sigma + graphology and extract WORKBENCH_CSS to src/styles/workbench.css</name>
  <files>
    package.json
    src/styles/workbench.css
    src/main.tsx
    src/App.tsx
  </files>
  <action>
    Add minimal WebGL graph dependencies and clean up `src/App.tsx` by extracting inline CSS into a dedicated stylesheet.

    Steps:
    1. Run `npm install sigma graphology` (strictly these 2 runtime packages).
    2. Move the `WORKBENCH_CSS` string from `src/App.tsx` verbatim into `src/styles/workbench.css`.
    3. Import `'./styles/workbench.css'` in `src/main.tsx` right after `'./styles/tokens.css'`.
    4. Remove `WORKBENCH_CSS` and both `<style>{WORKBENCH_CSS}</style>` elements from `src/App.tsx`.

    AVOID: Installing `@react-sigma/core` (React 19 peer conflicts & unnecessary wrapper overhead) or ForceAtlas2 layout bloat.
    USE: Direct `sigma` + `graphology` and plain CSS file import via Vite.
  </action>
  <verify>
    npx tsc --noEmit
    npm run build
    npx vitest run
  </verify>
  <done>
    `sigma` and `graphology` appear in `package.json` dependencies, `src/styles/workbench.css` exists, `src/App.tsx` has zero inline CSS blocks, and typecheck + build + existing tests all pass.
  </done>
</task>

<task type="auto">
  <name>Implement deterministic high-scale circular layouts &amp; graph query utilities</name>
  <files>
    src/lib/graphLayout.ts
    src/lib/graphQuery.ts
  </files>
  <action>
    Create pure TypeScript modules for Graphology graph construction, deterministic `tiered` and `radial` layouts, neighborhood Focus Mode BFS, and ranked multi-field node search.

    Steps:
    1. In `src/lib/graphLayout.ts`:
       - Export `LayoutMode = 'tiered' | 'radial'`, `SigmaNodeAttributes` (`x`, `y`, `size`, `color`, `label`, `category`, `fileStatus`, `degree`), and `SigmaEdgeAttributes` (`color`, `size`, `kind`, `type`).
       - Export `CATEGORY_HEX: Record<NodeCategory, string>` matching `.gsd/DESIGN.md` verbatim (`pages: '#a78bfa'`, `components: '#38bdf8'`, `functionalities: '#34d399'`, `stylesheets: '#f472b6'`, `assets: '#94a3b8'`, `external: '#475569'`).
       - Implement `computeNodePositions(nodes: GraphNode[], mode: LayoutMode): Map<string, { x: number; y: number }>`:
         - `tiered`: group by tier order `['pages', 'components', 'functionalities', 'stylesheets', 'assets', 'external']`; sort each tier by `(inDegree + outDegree)` descending then `id` ascending; wrap dense tiers into sub-columns (e.g. max 24 rows per sub-column) with guaranteed spacing so no two nodes ever share coordinates even at 2,500+ nodes.
         - `radial`: sort nodes by total degree descending then category/id; place on concentric golden-angle spiral rings (`r = step * Math.sqrt(index + 1)`, `theta = index * GOLDEN_ANGLE`) ensuring finite, collision-free circular dispersion.
       - Implement `buildGraphologyGraph(normalized: NormalizedGraph, mode: LayoutMode): MultiDirectedGraph<SigmaNodeAttributes, SigmaEdgeAttributes>` populating every node with circular `size: node.radius`, `color: CATEGORY_HEX[node.category]`, `(x, y)` from `computeNodePositions`, and every edge with `type: 'arrow'`, muted edge color (`#2e3342`), and `size: 1.2`.
       - Export `applyLayoutToGraph(graph, nodes, mode)` so switching between `tiered` and `radial` updates node `x`/`y` in place without rebuilding the Graphology instance.
    2. In `src/lib/graphQuery.ts`:
       - Implement `computeNeighborhood(edges: GraphEdge[], rootId: string, maxDepth: 1 | 2): { nodeIds: Set<string>; edgeIds: Set<string> }` using undirected BFS over incoming + outgoing edges (returns empty sets if `rootId` is empty or has no matching node when validated against `nodes`, or at least handles nonexistent root cleanly — accept `validNodeIds?: Set<string>` or check `edges` and include `rootId` only when present in `nodes` so unknown root IDs return empty sets!). Signature: `computeNeighborhood(nodes: GraphNode[], edges: GraphEdge[], rootId: string, maxDepth: 1 | 2)`.
       - Implement `searchGraphNodes(nodes: GraphNode[], query: string, limit = 12): GraphNode[]`: trimmed case-insensitive search ranking exact ID/label match > prefix ID/label match > substring match across `id`, `label`, `fileLocation`, `relevantFiles`, `description`, component `props` keys, functionality `api_endpoints` & `database_entities`, and stylesheet/component `css_variables` & `css_selectors`. Returns `[]` for blank queries.

    AVOID: Nondeterministic `Math.random()` coordinates (causes jarring layout jumps on reload) or O(N^2) layout loops that stall at 2,000+ nodes.
    USE: O(N log N) deterministic math and `MultiDirectedGraph` from `graphology`.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/lib/graphLayout.ts` and `src/lib/graphQuery.ts` compile cleanly under strict TypeScript with zero errors.
  </done>
</task>

<task type="auto">
  <name>Write behavioral &amp; 2,500-node scale benchmark Vitest suite</name>
  <files>
    src/lib/__tests__/graphEngine.test.ts
  </files>
  <action>
    Write Vitest tests proving layout correctness, 2,500-node scale speed, neighborhood BFS accuracy, and multi-field search ranking including negative cases.

    Steps:
    1. Build a deterministic synthetic generator creating a `NormalizedGraph` with `2500` nodes across all 6 categories and `5000` directed edges.
    2. Assert `buildGraphologyGraph(synthetic, 'tiered')` and `buildGraphologyGraph(synthetic, 'radial')`:
       - Complete each build in under `500ms`.
       - Produce `graph.order === 2500` and `graph.size === 5000`.
       - Assign finite non-NaN `(x, y)` coordinates with **zero duplicate coordinate pairs** (`Set` of `"x,y"` has size `2500`).
    3. Test `computeNeighborhood(nodes, edges, rootId, 1)` vs `maxDepth = 2` on a chain `A -> B -> C -> D`:
       - Depth 1 from `A` includes `{A, B}` and excludes `C`, `D`.
       - Depth 2 from `A` includes `{A, B, C}` and excludes `D`.
       - Negative case: unknown `rootId: 'DoesNotExist'` returns empty `nodeIds` and empty `edgeIds`.
    4. Test `searchGraphNodes`:
       - Matches functionality by `api_endpoints` (`/api/orders`), stylesheet by `css_variables` (`--accent-purple`), component by `fileLocation` (`src/components/TopBar.tsx`), and ranks exact ID match ahead of substring matches.
       - Negative cases: blank/whitespace query returns `[]`; unmatched query `'zzzz_no_match'` returns `[]`.

    AVOID: Mocking `graphology` or asserting trivial truthiness.
    USE: Real `MultiDirectedGraph` instances, exact counts, timing bounds, and coordinate uniqueness checks.
  </action>
  <verify>
    npx vitest run
  </verify>
  <done>
    All tests in `src/lib/__tests__/graphEngine.test.ts` (and all prior Phase 1 tests) pass via `npx vitest run` with 0 failures.
  </done>
</task>

</tasks>

<verification>
After all tasks complete, verify:
- [ ] `npx tsc --noEmit` exits 0
- [ ] `npm run build` exits 0
- [ ] `npx vitest run` passes all unit, bridge, and 2,500-node benchmark tests
</verification>

<success_criteria>
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Zero regressions in Phase 1 tests
</success_criteria>
