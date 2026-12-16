---
phase: 2
plan: 2
completed_at: 2026-12-17T01:26:00+08:00
status: complete
---

# Summary: Plan 2.2 — Circular-Node WebGL GraphCanvas, Dark Sigma Renderers & Floating Search/Controls Toolbar

## Results
- 3/3 tasks completed and atomically committed
- Implemented Sigma v4 (`sigma@4.1.1`) dark-mode WebGL circular-node renderer config (`DARK_SIGMA_STYLES`, `DARK_SIGMA_SETTINGS`, `createDarkSigmaPrimitives` with `sdfCircle` + `extremityArrow`) and pure non-mutating `reduceNodeAttributes` / `reduceEdgeAttributes` helpers
- Built imperative WebGL `GraphCanvas` React component with `GraphCanvasHandle` (`zoomIn`, `zoomOut`, `fitView`, `focusNode`), O(1) memoized 1-hop hover/selection neighbor lookup, `1-hop`/`2-hop` Focus Mode via `computeNeighborhood`, `doubleClickNode` focus toggle, and clean `renderer.kill()` lifecycle
- Built floating `CanvasToolbar` with `150ms`-debounced `Ctrl+K`/`Cmd+K` search (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`, `role="combobox"`/`role="listbox"`), 6 circular Category Layer Toggle chips with `tabular-nums` counts, `Tiered`/`Radial` layout switcher, `All`/`1-hop`/`2-hop` Focus Depth control, and `+`/`−`/`Fit` camera buttons
- Added 6 pure Vitest specs in `src/lib/__tests__/sigmaReducers.test.ts` verifying dark config invariants, category visibility filtering, selected/hovered `#8b5cf6` + `#14161b` styling, Focus Mode isolation, and input immutability

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Implement dark-mode circular Sigma renderers, pure reducer functions & GraphCanvas | `fe06a54` | ✅ |
| 2 | Build floating debounced Ctrl+K Search, Layer Toggles & Canvas Controls | `9688cdb` | ✅ |
| 3 | Write unit tests for Sigma node/edge reducer states (and decouple WebGL2 primitives) | `eddb779` | ✅ |

## Deviations Applied
- **[Rule 3 - Blocking] Aligned Sigma v4.1.1 APIs in `sigmaRenderers.ts` & `GraphCanvas.tsx`**: `package.json` resolves `sigma@^4.1.1`, whose rendering pipeline uses WebGL SDF `PrimitivesDeclaration` (`sdfCircle`, `extremityArrow`), `StylesDeclaration` (`shape: 'circle'`, `labelColor: '#f1f3f7'`, `backdropColor: '#14161b'`, `backdropBorderColor: '#8b5cf6'`, `stage: { background: '#090a0c' }`), and `nodeReducer`/`edgeReducer` (`visibility`, `labelVisibility`, `backdropVisibility`) instead of Sigma v3 2D Canvas `defaultDrawNodeLabel`/`defaultDrawNodeHover` settings. Implemented against the verified `sigma@4.1.1` types and runtime APIs (`setGraph`, `scheduleRefresh`, `autoRescale: 'once'`).
- **[Rule 1 - Bug] Decoupled `sigma/rendering` imports out of `src/lib/sigmaRenderers.ts`**: Initial Vitest execution failed with `ReferenceError: WebGL2RenderingContext is not defined` because `sigma/rendering` evaluates `WebGL2RenderingContext` at import time. Moved `createDarkSigmaPrimitives()` into `src/components/GraphCanvas.tsx`, leaving `src/lib/sigmaRenderers.ts` 100% pure TypeScript (`import type` only) testable in Node without DOM/WebGL mocks.

## Files Changed
- `src/lib/sigmaRenderers.ts` — Exported `GraphVisualState`, `NodeReducerInput`, `EdgeReducerInput`, `DARK_LABEL_MARGIN`, `DARK_LABEL_COLOR`, `DARK_SIGMA_STYLES`, `DARK_SIGMA_SETTINGS`, `reduceNodeAttributes`, and `reduceEdgeAttributes`.
- `src/components/GraphCanvas.tsx` — Implemented imperative `Sigma` v4 WebGL2 canvas (`createDarkSigmaPrimitives` with `sdfCircle` + `extremityArrow`), `GraphCanvasHandle` (`zoomIn`, `zoomOut`, `fitView`, `focusNode`), stage/node event wiring, WebGL fallback alert, and `renderer.kill()` cleanup.
- `src/components/CanvasToolbar.tsx` — Implemented `pointer-events: none` floating overlay with top-left debounced (`150ms`) `Ctrl+K` combobox search, 6 circular Category Layer Toggle chips, and bottom-right `Tiered`/`Radial`, `All`/`1-hop`/`2-hop`, and `+`/`−`/`Fit` controls.
- `src/lib/__tests__/sigmaReducers.test.ts` — Added 6 Vitest behavioral assertions for dark-mode config invariants, hidden category filtering, purple selection/hover styling, Focus Mode isolation, and reducer input immutability.
- `update-logs.md` — Recorded Plan 2.2 changes and verification results.

## Verification
- `npx tsc --noEmit` — ✅ Passed (exit code `0`)
- `npm run build` — ✅ Passed (`vite v8.4.4`, `21 modules transformed`, `dist/index.html` 0.49 kB, `dist/assets/index-BOkKcyVa.css` 10.37 kB, `dist/assets/index-DJWWsv23.js` 236.29 kB in `422ms`)
- `npx vitest run` — ✅ Passed (`Test Files 4 passed (4)`, `Tests 21 passed (21)` across `normalizeGraph.test.ts` [5], `sigmaReducers.test.ts` [6], `graphEngine.test.ts` [5], and `piBridgePlugin.test.ts` [5])
- `ProjectIntelligence` sync (`registry_manager.py scan AG-CF.Graph --incremental` & `validate AG-CF.Graph`) — ✅ Passed (`NEW_DISCOVERED: 3`, `VALIDATION: PASSED`, `ERRORS: 0`)

## Deferred
- `GraphCanvas` and `CanvasToolbar` are decoupled components awaiting Wave 3 (`3-PLAN.md`) integration into the 3-pane workbench (`src/App.tsx`), at which point live browser WebGL screenshot verification of the mounted circular graph canvas will run.
