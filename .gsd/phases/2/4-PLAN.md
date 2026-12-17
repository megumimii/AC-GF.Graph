---
phase: 2
plan: 4
wave: 4
gap_closure: true
depends_on:
  - 3
files_modified:
  - src/components/GraphCanvas.tsx
  - src/App.tsx
  - src/lib/sigmaRenderers.ts
  - src/lib/__tests__/sigmaReducers.test.ts
autonomous: true

must_haves:
  truths:
    - "GraphCanvas.focusNode() computes camera coordinates via renderer.graphToFramedGraph() from Graphology node attributes and skips redundant scheduleRefresh() on initial mount"
    - "Clicking any incoming or outgoing relationship chip in NodeInspector while on Overview Telemetry switches to Graph View, selects the target node, and pans the Sigma camera directly onto the visible circular node (no blank canvas)"
    - "npx tsc --noEmit, npm run build, npx vitest run, and headless browser cross-view navigation check all pass"
  artifacts:
    - "Updated src/components/GraphCanvas.tsx and src/App.tsx"
    - "Camera target framing regression tests in src/lib/__tests__/sigmaReducers.test.ts"
---

# Plan 2.4 (Gap Closure): Fix Cross-View Camera Framing Race in `GraphCanvas.focusNode()`

## Objective
Resolve the Phase 2 verification gaps where clicking a relationship chip in `NodeInspector` from `Overview Telemetry` remounts `GraphCanvas` and invokes `focusNode()` while Sigma v4's `scheduleRefresh()` has synchronously reset `nodeDataCache` to un-normalized raw graph coordinates—animating the camera off-screen into empty black void.

## Context
Load these files for context:
- `.gsd/phases/2/VERIFICATION.md`
- `src/components/GraphCanvas.tsx`
- `src/App.tsx`
- `src/lib/sigmaRenderers.ts`
- `src/lib/__tests__/sigmaReducers.test.ts`

## Tasks

<task type="auto">
  <name>Fix focusNode framed-coordinate lookup and redundant mount refresh in GraphCanvas &amp; App</name>
  <files>
    src/lib/sigmaRenderers.ts
    src/components/GraphCanvas.tsx
    src/App.tsx
  </files>
  <action>
    Eliminate the un-normalized coordinate race in `GraphCanvas.focusNode()` and harden `App.tsx`'s deferred cross-view focus effect.

    Steps:
    1. In `src/lib/sigmaRenderers.ts`, export a small pure helper `resolveCameraNodeTarget(graph: { hasNode: (id: string) => boolean; getNodeAttributes: (id: string) => { x: number; y: number } }, toFramed: (coords: { x: number; y: number }) => { x: number; y: number }, nodeId: string): { x: number; y: number } | null` that verifies `graph.hasNode(nodeId)`, reads `{ x, y }`, passes them to `toFramed`, and returns the framed `{ x, y }` only if both numbers are finite (`Number.isFinite`), otherwise `null`.
    2. In `src/components/GraphCanvas.tsx`:
       - Update `focusNode(nodeId)` inside `useImperativeHandle` to compute the camera target using `resolveCameraNodeTarget(renderer.getGraph(), (coords) => renderer.graphToFramedGraph(coords), nodeId)` instead of `renderer.getNodeDisplayData(nodeId)`. Animate camera to `{ x: target.x, y: target.y, ratio: 0.35 }` when `target !== null`.
       - Track whether the initial mount refresh has already run (`hasInitialVisualSyncRef`) in the `[visualState]` `useEffect` so initial mount does not call a redundant `renderer.scheduleRefresh()` (since `new Sigma(...)` already evaluates `nodeReducer`/`edgeReducer` synchronously with `visualStateRef.current` during construction). Reset `hasInitialVisualSyncRef.current = false` in mount cleanup.
    3. In `src/App.tsx` (`pendingFocusNodeIdRef` `useEffect`, lines 206-215):
       - Clear `pendingFocusNodeIdRef.current = null` inside the `requestAnimationFrame` callback right before calling `canvasRef.current?.focusNode(pendingId)` (rather than clearing before `rAF` fires) so a cancelled animation frame never loses a pending cross-view focus target.

    AVOID: Calling `renderer.getNodeDisplayData(nodeId)` for camera coordinates (Sigma v4 `refresh({ schedule: true })` overwrites `nodeDataCache` with raw un-normalized coordinates until the next `render()` frame).
    USE: `renderer.graphToFramedGraph()` on canonical Graphology coordinates, which always projects into `[0, 1]` framed camera space.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `GraphCanvas.tsx`, `sigmaRenderers.ts`, and `App.tsx` compile cleanly under strict TypeScript (`npx tsc --noEmit` exits `0`).
  </done>
</task>

<task type="auto">
  <name>Add regression unit tests &amp; empirically verify cross-view relationship chip navigation</name>
  <files>
    src/lib/__tests__/sigmaReducers.test.ts
  </files>
  <action>
    Add Vitest coverage for `resolveCameraNodeTarget` and run full build + unit + live browser checks to prove the blank-canvas bug is resolved.

    Steps:
    1. In `src/lib/__tests__/sigmaReducers.test.ts`, add tests for `resolveCameraNodeTarget`:
       - Translates raw graph coordinates (e.g., `(-160, 180)`) via `toFramed` into normalized `[0, 1]` camera coordinates even when display cache is stale.
       - Negative cases: returns `null` when `nodeId` is missing from graph or when `toFramed` yields `NaN` / `Infinity`.
    2. Run `npx tsc --noEmit`, `npm run build`, and `npx vitest run`.
    3. Run headless browser check against live Vite (`http://127.0.0.1:5173`): select a node, switch to `Overview Telemetry`, click an incoming/outgoing relationship chip in `NodeInspector`, wait for transition to `Graph View`, and confirm via screenshot inspection that the target circular node is visible and centered (NOT a blank canvas) with zero console errors.

    AVOID: Leaving temporary browser test scripts inside the repository workspace.
    USE: Real `Vitest` assertions and live Chrome screenshot proof.
  </action>
  <verify>
    npx vitest run
  </verify>
  <done>
    All Vitest specs pass (`0` failures), production build succeeds, and cross-view `Overview` → relationship chip → `Graph View` renders the focused circular node cleanly in live browser verification.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `GraphCanvas.focusNode()` uses `graphToFramedGraph()` instead of `getNodeDisplayData()` and skips redundant mount `scheduleRefresh()`
- [ ] Clicking a relationship chip in `NodeInspector` from `Overview Telemetry` switches to `Graph View` and frames the target circular node without a blank canvas
- [ ] `npx tsc --noEmit`, `npm run build`, and `npx vitest run` all pass with zero regressions

## Success Criteria
- [ ] All tasks verified passing
- [ ] Both failed Phase 2 must-haves confirmed passing via independent `/verify 2` re-verification
- [ ] Zero regressions in Phases 1 & 2
