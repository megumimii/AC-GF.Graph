---
phase: 1
plan: 2
completed_at: 2026-12-17T00:43:19+08:00
status: complete
---

# Summary: Plan 1.2 — Zero-Backend Vite Canonical Bridge, Dark/Purple Workbench Shell & Windows Lifecycle

## Results
- 3/3 tasks completed and atomically committed
- Zero-backend Vite canonical registry bridge (`/__pi/*`) verified end-to-end with real temp `PI_DATA_DIR` integration tests and live localhost startup/shutdown lifecycle checks
- All TypeScript, Vite production build, and Vitest verification gates passed with zero errors and zero orphaned `node` processes

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Build zero-backend Vite canonical registry bridge plugin & filesystem integration tests | `322c5ec` | ✅ |
| 2 | Wire typed frontend client & Dark/Purple Workbench Shell with Project Selector, Empty State & Shutdown Flow | `7174ca1` | ✅ |
| 3 | Create clickable Windows launcher (`Launch-AG-CF-Graph.bat`) & verify live startup/shutdown lifecycle | `082119b` | ✅ |

## Deviations Applied
None — executed as planned.

## Files Changed
- `server/piBridgePlugin.ts` — Created zero-backend Vite Connect middleware plugin using Node built-ins (`node:fs/promises`, `node:path`, `node:os`) serving read-only `/__pi/health`, `/__pi/projects`, `/__pi/projects/:projectId/registries` (synthesizing empty collection files if omitted), and localhost-confirmed `POST /__pi/shutdown` (`X-AG-Confirm: shutdown`) with `PROJECT_ID_PATTERN` & `path.relative` traversal guards returning HTTP `400`/`403`/`404`/`405`.
- `server/__tests__/piBridgePlugin.test.ts` — Added 5 integration tests launching real `ViteDevServer` instances on `127.0.0.1:0` against isolated `fs.mkdtemp` `PI_DATA_DIR` directories, covering empty `Project/` handling, sorted `ProjectSummary` counts, 6-file registry loading, raw & URL-encoded path traversal rejection (`400`), missing project handling (`404`), `Host` + `X-AG-Confirm` shutdown enforcement (`403`/`405`/`200`), and `PI_DATA_DIR` fallback.
- `vite.config.ts` — Registered `piBridgePlugin()` alongside `@vitejs/plugin-react`.
- `src/lib/piClient.ts` — Added typed fetch wrappers (`fetchBridgeHealth`, `fetchProjects`, `fetchProjectRegistries`, `requestShutdown`) with `cache: 'no-store'` and structured JSON error extraction.
- `src/components/TopBar.tsx` — Built `48px` `#0e1014` workbench bar with circular purple node-cluster SVG mark, project `<select>` selector, `tabular-nums` node/edge/issue telemetry pills, Refresh button, and two-step inline **Shutdown** (`Confirm Exit` / `Cancel`) flow.
- `src/components/ProjectOverview.tsx` — Built `.gsd/DESIGN.md`-compliant matte dark overview layout reserving purple (`--accent-purple-border`) for the primary active Project Summary card and Empty Registry card, neutral charcoal category breakdown bars with circular category dots (`--node-*`), missing-file / broken-reference diagnostic list, and `registry_manager.py create-project` copyable command for empty registries.
- `src/App.tsx` — Wired mount/selection registry loading with stale-request guarding, `normalizeProjectRegistries` memoization, loading/error/empty states, and calm `"AG-CF.Graph Stopped — Local server terminated. You can close this browser tab."` screen upon confirmed shutdown.
- `Launch-AG-CF-Graph.bat` — Created portable `%~dp0` Windows batch launcher checking `where node`, running `npm install` if `node_modules` is absent, and starting `npx vite --host 127.0.0.1 --open`.

## Verification
- `npx tsc --noEmit` — ✅ Passed (exit code `0`)
- `npm run build` — ✅ Passed (`vite v8.4.4`, `20 modules transformed`, `dist/index.html`, `dist/assets/index-BKi384Dn.css`, `dist/assets/index-9eFCOPto.js` built in `337ms`)
- `npx vitest run` — ✅ Passed (`Test Files 2 passed (2)`, `Tests 10 passed (10)` across `src/lib/__tests__/normalizeGraph.test.ts` and `server/__tests__/piBridgePlugin.test.ts`)
- Live Vite lifecycle verification (`127.0.0.1:5199`):
  - `GET /__pi/health` → `200 {"ok":true,"piRoot":"C:\\Users\\Isaac\\.gemini\\config\\skills\\ProjectIntelligence","hasProjectsDir":true}`
  - `GET /__pi/projects` → `200 {"projects":[]}`
  - `GET /` → `200`
  - `POST /__pi/shutdown` with `X-AG-Confirm: shutdown` → `200 {"ok":true,"message":"Shutting down AG-CF.Graph"}`, `PROC_EXITED: True EXIT_CODE: 0`, `ORPHAN_5199_NODES: 0`
- `Test-Path .\Launch-AG-CF-Graph.bat` — ✅ `True`

## Deferred / Notes for Next Step
- Browser visual screenshot inspection (`anti-ui-slop` / `impeccable` rendered screenshot check) was not executed inside this CLI-only executor session and should be captured during `/verify 1` (Phase 1 verification).
