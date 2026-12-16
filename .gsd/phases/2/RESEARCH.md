# Phase 2 Research — Scalable Circular-Node Graph Engine & Obsidian Workbench UI

> **Phase:** 2  
> **Discovery Level:** Level 2 (WebGL graph engine selection, Sigma.js v3 dark-mode rendering APIs, React 19 compatibility, and deterministic 2,000+ node layout design)  
> **Date:** 2026-12-17

---

## 1. Existing Phase 1 Codebase Audit

- **Installed Runtime Stack (`package.json`):** React `^19.3.1`, React DOM `^19.3.1`, TypeScript `^7.0.2`, Vite `^8.4.4`, Vitest `^5.1.2`.
- **Canonical Data Contract (`src/types/registry.ts`):** `NormalizedGraph` already delivers `nodes: GraphNode[]` (with `id`, `label`, `category`, `fileLocation`, `relevantFiles`, `fileStatus`, `inDegree`, `outDegree`, `radius`, `hasAiDescription`, `raw`), `edges: GraphEdge[]` (`id`, `source`, `target`, `kind`), `issues`, and `stats`.
- **Styles Architecture (`src/App.tsx`, `src/styles/tokens.css`):** `tokens.css` already defines all `.gsd/DESIGN.md` Obsidian/Purple CSS custom properties (`--bg-canvas: #090a0c`, `--accent-purple: #8b5cf6`, `--node-*`). `src/App.tsx` currently holds ~640 lines of inline `WORKBENCH_CSS` — extracting it to `src/styles/workbench.css` in Plan 2.1 keeps `App.tsx` lean before adding the 3-pane workbench.

---

## 2. WebGL Circular-Node Renderer Choice: `sigma` v3 + `graphology` Directly

### Why `sigma` + `graphology` WITHOUT `@react-sigma/core`
1. **Zero React 19 Peer-Dependency Conflicts:** `@react-sigma/core` frequently lags behind React 19 peer ranges; mounting `new Sigma(graph, container, settings)` directly in a focused `useEffect` inside `src/components/GraphCanvas.tsx` takes ~50 lines and follows `ponytail` minimalism.
2. **Circular Nodes Built Into WebGL Core:** `defaultNodeType: 'circle'` renders thousands of anti-aliased WebGL discs natively at 60 FPS, honoring the strict `.gsd/DESIGN.md` circular-node mandate.
3. **Zero-Mutation Interactive Reducers:** Sigma v3's `nodeReducer` and `edgeReducer` dynamically apply category layer toggles, Focus Mode neighborhood isolation, and `#8b5cf6` purple selection/hover highlights on every render pass without mutating Graphology data.

### Critical Sigma v3 Dark-Mode Pitfalls (Verified)
- **No Global `labelColor` Setting:** Sigma v3 defaults to dark text labels and a bright white hover background pill — both clash with `#090a0c` obsidian canvas.
- **Required Fix (`src/lib/sigmaRenderers.ts`):** Provide custom `defaultDrawNodeLabel` (off-white `#f1f3f7` text on `#090a0c`) and `defaultDrawNodeHover` (circular `#8b5cf6` purple outer halo ring + matte `#14161b` pill with `1px solid #323644` border and `#f1f3f7` text).
- **Semantic Zoom Thresholds:** Configure `labelRenderedSizeThreshold: 8`, `labelDensity: 0.07`, `labelGridCellSize: 120`, and `defaultEdgeType: 'arrow'` so 2,000+ nodes stay clean and readable while zooming.
- **WebGL Context Hygiene:** Always call `renderer.kill()` on effect cleanup/project change to prevent WebGL context leaks.

---

## 3. Zero-Dependency High-Scale Deterministic Layouts (`src/lib/graphLayout.ts`)

Instead of nondeterministic force-directed hairballs or extra layout packages, implement two deterministic TypeScript layouts that position **2,500+ circular nodes in <50ms**:
1. **`tiered` (Default Architectural Flow):**
   - 6 architectural columns in canonical reading order: `pages` → `components` → `functionalities` → `stylesheets` → `assets` → `external`.
   - Nodes within each tier are sorted by total degree descending (key architectural hubs near top).
   - Dense tiers (>24 nodes) wrap cleanly into evenly spaced sub-columns so thousands of nodes never collide or overlap vertically.
2. **`radial` (Concentric Hub Topology):**
   - Places highest-degree architectural hubs on inner concentric rings and lower-degree leaves outward using golden-angle spacing for crisp circular geometry.

---

## 4. 3-Pane Obsidian Telemetry Workbench (`.gsd/DESIGN.md`)

- **Top Bar (`48px`, `#0e1014`):** Existing `TopBar.tsx` with circular purple logo mark, project selector, node/edge/issue telemetry pills, refresh, and two-step Shutdown.
- **Left Slim Icon Rail (`52px`, `#0e1014`):** `SideRail.tsx` switching between **Graph Canvas** and **Overview Telemetry**, plus Inspector drawer toggle, using restrained `#8b5cf6` purple only on the active indicator.
- **Center Canvas (`#090a0c`):** Full-height WebGL `GraphCanvas.tsx` with floating `CanvasToolbar.tsx` (top-left debounced `Ctrl+K` search + category layer pills; bottom-right `Tiered`/`Radial` layout switcher, `All`/`1-hop`/`2-hop` Focus Mode control, `Zoom +`, `Zoom −`, `Fit View`).
- **Right Progressive Inspector (`340px`, `#14161b`):** `NodeInspector.tsx` displaying circular category indicator, compact boxed `tabular-nums` stat strip (`In`, `Out`, `Issues`, `Degree`), and collapsible **Levels 1–4** sections (`Overview`, `Interface`, `Relationships` with click-to-pan chips, `Metadata & Raw JSON`).
