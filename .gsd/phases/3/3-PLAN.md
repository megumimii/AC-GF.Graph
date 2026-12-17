---
phase: 3
plan: 3
wave: 2
depends_on:
  - 1
gap_closure: false
files_modified:
  - src/lib/piClient.ts
  - src/hooks/usePiLiveSync.ts
  - src/hooks/__tests__/usePiLiveSync.test.ts
  - src/lib/sigmaRenderers.ts
  - src/lib/__tests__/sigmaReducers.test.ts
  - src/components/GraphCanvas.tsx
autonomous: true

must_haves:
  truths:
    - "src/lib/piClient.ts provides typed calls for /validate, /drift, POST /scan (with X-AG-Action: scan), and /operations, and usePiLiveSync subscribes cleanly to import.meta.hot custom events with StrictMode-safe off() cleanup"
    - "Sigma reducers (reduceNodeAttributes and reduceEdgeAttributes) support non-mutating GraphLensOverlay overrides while preserving shape: 'circle' and keeping multi-hop / lens highlights intact when a node is selected or hovered"
    - "GraphCanvas accepts optional lensOverlay prop, re-evaluates Sigma display buffers cleanly, and preserves camera coordinates across live registry refreshes on the same project and layout"
  artifacts:
    - "Updated src/lib/piClient.ts, src/hooks/usePiLiveSync.ts, and passing src/hooks/__tests__/usePiLiveSync.test.ts"
    - "Updated src/lib/sigmaRenderers.ts and passing src/lib/__tests__/sigmaReducers.test.ts"
    - "Updated src/components/GraphCanvas.tsx"
  key_links:
    - "usePiLiveSync calls subscribePiLiveSync(import.meta.hot, handlers) reacting to pi:registry-changed and pi:operations-updated"
    - "GraphCanvas threads lensOverlay into visualState -> reduceNodeAttributes / reduceEdgeAttributes"
---

# Plan 3.3: Typed Client Bridge, Live Sync Hook & Non-Mutating Sigma Lens Overlay

## Objective
Extend the client bridge (`src/lib/piClient.ts`), implement the StrictMode-safe Vite WebSocket live-sync subscription hook (`src/hooks/usePiLiveSync.ts`) with unit tests, add non-mutating `GraphLensOverlay` support to `src/lib/sigmaRenderers.ts`, and thread `lensOverlay` into `src/components/GraphCanvas.tsx` while preserving camera stability across live refreshes.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/DESIGN.md
- .gsd/phases/3/RESEARCH.md
- src/types/telemetry.ts
- src/lib/piClient.ts
- src/lib/sigmaRenderers.ts
- src/lib/__tests__/sigmaReducers.test.ts
- src/components/GraphCanvas.tsx

## Tasks

<task type="auto">
  <name>Extend Client Bridge &amp; Implement StrictMode-Safe Live Sync Hook</name>
  <files>
    src/lib/piClient.ts
    src/hooks/usePiLiveSync.ts
    src/hooks/__tests__/usePiLiveSync.test.ts
  </files>
  <action>
    Add typed fetchers for validation, drift, incremental scan, and operations log to `src/lib/piClient.ts`, and implement `usePiLiveSync` subscribing to Vite's HMR custom WebSocket channel.

    Steps:
    1. In `src/lib/piClient.ts`:
       - Import `DriftScanReport`, `OperationLogEntry`, and `ValidationReport` from `../types/telemetry`.
       - Export `fetchProjectValidation(projectId: string): Promise<ValidationReport>` calling `GET /__pi/projects/${encodeURIComponent(projectId)}/validate`.
       - Export `fetchProjectDrift(projectId: string): Promise<DriftScanReport>` calling `GET /__pi/projects/${encodeURIComponent(projectId)}/drift`.
       - Export `triggerIncrementalScan(projectId: string): Promise<DriftScanReport>` calling `POST /__pi/projects/${encodeURIComponent(projectId)}/scan` with header `'X-AG-Action': 'scan'`.
       - Export `fetchOperationsLog(options?: { projectId?: string; limit?: number }): Promise<OperationLogEntry[]>` building query string cleanly (`project`, `limit`) for `GET /__pi/operations` and returning `Array.isArray(data.operations) ? data.operations : []`.
    2. Create `src/hooks/usePiLiveSync.ts`:
       - Export `PiHotContext` minimal interface matching Vite's `import.meta.hot`: `{ on: (event: string, cb: (payload: unknown) => void) => void; off: (event: string, cb: (payload: unknown) => void) => void }`.
       - Export pure testable helper `subscribePiLiveSync(hot: PiHotContext | undefined, handlers: { onRegistryChanged: (payload: PiRegistryChangedPayload) => void; onOperationsUpdated: (payload: PiOperationsUpdatedPayload) => void; onConnectionChange?: (connected: boolean) => void }): () => void`:
         - When `!hot`, call `onConnectionChange?.(false)` and return a no-op cleanup.
         - Register exact handler refs for `'pi:registry-changed'`, `'pi:operations-updated'`, `'vite:ws:disconnect'`, `'vite:ws:connect'`, defensively normalizing incoming payloads (ensuring `projectIds` and `files` are string arrays).
         - Return cleanup that calls `hot.off(...)` with the exact same listener references.
       - Export React hook `usePiLiveSync(options: { onRegistryChanged: (payload: PiRegistryChangedPayload) => void; onOperationsUpdated: (payload: PiOperationsUpdatedPayload) => void; hotContext?: PiHotContext | null })` returning `{ isLiveConnected: boolean; lastEventAt: string | null }`:
         - Store latest callbacks in `useRef` so `useEffect` registers listeners once on mount (`hotContext === undefined ? import.meta.hot : (hotContext ?? undefined)`) without re-subscribing on every render, and tears down cleanly under React 19 `StrictMode`.
    3. Create `src/hooks/__tests__/usePiLiveSync.test.ts` (running cleanly in Node Vitest without `jsdom`):
       - Verify `subscribePiLiveSync` registers `'pi:registry-changed'`, `'pi:operations-updated'`, `'vite:ws:disconnect'`, `'vite:ws:connect'`, forwards normalized payloads, updates connection status on disconnect/connect, and removes the exact listener callbacks on cleanup so subsequent emits do nothing.
       - Verify graceful fallback (`onConnectionChange(false)` and no throw) when `hot` is `undefined`.

    AVOID: Inline anonymous callbacks in `hot.on()` without retaining exact references for `hot.off()`, or adding `jsdom` dependencies just to test a WebSocket adapter.
    USE: Pure `subscribePiLiveSync` adapter + ref-backed `usePiLiveSync` hook.
  </action>
  <verify>
    npx vitest run src/hooks/__tests__/usePiLiveSync.test.ts
  </verify>
  <done>
    `src/lib/piClient.ts` compiles cleanly and all tests in `src/hooks/__tests__/usePiLiveSync.test.ts` pass via `npx vitest run`.
  </done>
</task>

<task type="auto">
  <name>Add Non-Mutating GraphLensOverlay Support to Sigma Reducers &amp; Tests</name>
  <files>
    src/lib/sigmaRenderers.ts
    src/lib/__tests__/sigmaReducers.test.ts
  </files>
  <action>
    Extend `reduceNodeAttributes` and `reduceEdgeAttributes` in `src/lib/sigmaRenderers.ts` to support `GraphLensOverlay` cleanly across Blast Radius, CSS Cascade, and Health lenses while maintaining `shape: 'circle'` unconditionally.

    Steps:
    1. In `src/lib/sigmaRenderers.ts`:
       - Import `GraphLensOverlay` from `../types/telemetry` and add optional `lensOverlay?: GraphLensOverlay | null` to `GraphVisualState`.
       - In `reduceNodeAttributes`:
         - Hidden category or outside Focus Mode (`focusNodeIds`) still returns `visibility: 'hidden'` first.
         - Resolve `overlayColor = state.lensOverlay?.nodeColorOverrides?.get(nodeId)`.
         - When `nodeId === state.selectedNodeId`:
           - Keep `shape: 'circle'`, `highlighted: true`, dark backdrop + `#8b5cf6` border ring, `zIndex: 2`, and set `color: overlayColor ?? ACCENT_PURPLE` (so in Health lens a missing red node keeps its `#ef4444` semantic fill inside a purple selection ring, while Blast Radius root `#8b5cf6` or default selected node turns purple).
         - When `nodeId === state.hoveredNodeId`:
           - Keep `shape: 'circle'`, `highlighted: true`, dark backdrop + `#8b5cf6` border ring, `zIndex: 2`, and set `color: overlayColor ?? data.color`.
         - When `state.lensOverlay` is non-null:
           - If `state.lensOverlay.dimUnmatched` is `true` and `!(state.lensOverlay.highlightedNodeIds?.has(nodeId))`: dim circle to `DIMMED_NODE`, `label: ''`, `labelVisibility: 'hidden'`, `zIndex: 0`.
           - Else render visible circle with `color: overlayColor ?? data.color`, `labelColor: TEXT_OFF_WHITE`, `labelVisibility: 'auto'`, `zIndex: state.lensOverlay.highlightedNodeIds?.has(nodeId) ? 1 : 0`. (IMPORTANT: Do NOT let the default 1-hop `activeNeighbors` dimmer override multi-hop Blast Radius or CSS Cascade highlights when `lensOverlay` is active!)
         - When `state.lensOverlay` is `null`/`undefined`, preserve exact existing Phase 2 behavior (`activeNeighbors` 1-hop dimming).
       - In `reduceEdgeAttributes`:
         - Hidden category or outside `focusEdgeIds` still hides edge first.
         - When `state.lensOverlay` is non-null:
           - If `state.lensOverlay.edgeColorOverrides?.has(edgeId)` or `state.lensOverlay.highlightedEdgeIds?.has(edgeId)`: return `visibility: 'visible'`, `color: state.lensOverlay.edgeColorOverrides?.get(edgeId) ?? ACCENT_PURPLE`, `size: 1.8`, `depth: 'topEdges'`, `zIndex: 2`.
           - Else if `state.lensOverlay.dimUnmatched`: return `visibility: 'visible'`, `color: DIMMED_EDGE`, `size: 0.7`, `depth: 'edges'`, `zIndex: 0`.
           - Else fall through to default/touch-highlight edge logic.
    2. In `src/lib/__tests__/sigmaReducers.test.ts`:
       - Add unit tests verifying:
         - Blast Radius `lensOverlay` preserves multi-hop (`hop 2`) `nodeColorOverrides` and `edgeColorOverrides` even when `selectedNodeId` is set on the root node (and `activeNeighbors` only contains 1-hop nodes).
         - Health `lensOverlay` (`dimUnmatched: false`) recolors missing/stale/orphan/valid nodes while preserving `shape: 'circle'` and keeping semantic color visible when a problem node is selected.
         - Unmatched nodes and edges dim cleanly when `dimUnmatched: true`, and canonical input objects remain unmutated.

    AVOID: Letting Phase 2's 1-hop `activeNeighbors` check dim 2-hop/3-hop Blast Radius or CSS Cascade highlighted nodes when `lensOverlay` is active, or mutating input attributes.
    USE: Pure reducer branching with `lensOverlay` taking visual precedence over default 1-hop dimming while preserving `shape: 'circle'` and Focus/Category filters.
  </action>
  <verify>
    npx vitest run src/lib/__tests__/sigmaReducers.test.ts
  </verify>
  <done>
    All existing and new reducer tests in `src/lib/__tests__/sigmaReducers.test.ts` pass via `npx vitest run`.
  </done>
</task>

<task type="auto">
  <name>Thread Lens Overlay into GraphCanvas &amp; Preserve Camera Stability on Live Refresh</name>
  <files>
    src/components/GraphCanvas.tsx
  </files>
  <action>
    Wire `lensOverlay` cleanly into `src/components/GraphCanvas.tsx` and verify Sigma camera stability across live registry refreshes.

    Steps:
    1. In `src/components/GraphCanvas.tsx`:
       - Import `GraphLensOverlay` from `../types/telemetry`.
       - Add optional `lensOverlay?: GraphLensOverlay | null` to `GraphCanvasProps`.
       - Include `lensOverlay: lensOverlay ?? null` inside the `visualState` `useMemo` and dependency array (`lines 169-179`).
       - Verify live registry swap behavior (`lines 275-302`): when `normalizedGraph` updates with the same `projectInfo.id` and `layoutMode`, `renderer.setGraph(nextGraph)` preserves camera `{ x, y, ratio, angle }` without resetting or animating back to center, and `renderer.scheduleRefresh()` applies the current `visualState` cleanly. Verify also that if `mounted.projectId === normalizedGraph.projectInfo.id && !layoutChanged`, `setGraph` reads the camera state before `setGraph` and restores it if Sigma's internal `setGraph` ever alters it (defensive guard against Sigma `autoRescale` edge cases: capture `const prevCamera = !projectChanged && !layoutChanged ? renderer.getCamera().getState() : null;` and after `renderer.setGraph(nextGraph)` call `if (prevCamera) renderer.getCamera().setState(prevCamera);`).
       - Keep `sdfCircle()`, `DARK_SIGMA_STYLES`, `DARK_SIGMA_SETTINGS`, and `renderer.kill()` teardown intact.

    AVOID: Resetting camera coordinates or remounting `new Sigma(...)` when a live registry refresh arrives for the active project.
    USE: `renderer.setGraph(nextGraph)` + defensive camera state preservation + `visualState` memo refresh.
  </action>
  <verify>
    npx tsc --noEmit
    npm run build
  </verify>
  <done>
    `src/components/GraphCanvas.tsx` compiles cleanly under `npx tsc --noEmit` and `npm run build` exits 0.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `npx tsc --noEmit` exits 0
- [ ] `npm run build` exits 0
- [ ] `npx vitest run` passes `usePiLiveSync.test.ts` and `sigmaReducers.test.ts` alongside all existing tests
- [ ] Circular nodes (`shape: 'circle'`) and camera stability on live refresh are preserved unconditionally

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
