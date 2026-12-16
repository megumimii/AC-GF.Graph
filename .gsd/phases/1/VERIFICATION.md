---
phase: 1
verified: 2026-12-17T00:50:00+08:00
status: passed
score: 8/8 must-haves verified
is_re_verification: false
---

# Phase 1 Verification

> **Goal**: Foundation, Canonical Registry Bridge & App Lifecycle (`REQ-01`, `REQ-02`, `REQ-03` foundation)
> **Constraints Verified**: Zero-backend Vite + React + TypeScript localhost on `127.0.0.1` (zero FastAPI/Python web server); `.gsd/DESIGN.md` dark matte grayscale/black + restrained purple (`#8b5cf6`) theme with circular indicators.

## Must-Haves

### Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Vite + React + TypeScript builds cleanly with zero TypeScript errors | ✓ VERIFIED | `npx tsc --noEmit` exited `0`; `npm run build` exited `0` (`vite v8.4.4`, `20 modules transformed`, `dist/index.html`, `dist/assets/index-BKi384Dn.css`, `dist/assets/index-9eFCOPto.js` built in `309ms`). |
| 2 | Dark grayscale/black + restrained purple design tokens from `.gsd/DESIGN.md` are defined as CSS custom properties | ✓ VERIFIED | `src/styles/tokens.css` defines `--bg-canvas` (`#090a0c`), `--bg-rail` (`#0e1014`), `--bg-panel` (`#14161b`), `--bg-card` (`#1a1d24`), `--bg-card-hover` (`#222630`), `--border-subtle` (`#252832`), `--border-strong` (`#323644`), `--text-*`, `--accent-purple` (`#8b5cf6`), `--accent-purple-strong` (`#7c3aed`), `--status-*`, and `--node-*`; imported in `src/main.tsx` and visually verified in headless Edge screenshots (`1440x900`). |
| 3 | Canonical `ProjectIntelligence` JSON payloads normalize into deduplicated circular-ready graph nodes, directed edges, and broken-ref/missing-file diagnostics without mutating inputs | ✓ VERIFIED | `src/types/registry.ts` and `src/lib/normalizeGraph.ts` match `transaction_manager.py` schemas and bidirectional pairs (`pages`, `components`, `functionalities`, `stylesheets`, `assets`, `ext:` normalization, circular degree-clamped radii `6..22`). `npx vitest run` passed `5/5` tests in `src/lib/__tests__/normalizeGraph.test.ts`. |
| 4 | Vite local server serves canonical `ProjectIntelligence` registries read-only from `PI_DATA_DIR` or `~/.gemini/config/skills/ProjectIntelligence` on `127.0.0.1` with zero FastAPI/Python server | ✓ VERIFIED | `vite.config.ts` binds `host: '127.0.0.1'` and registers `piBridgePlugin()`. `server/piBridgePlugin.ts` uses only Node built-ins (`node:fs/promises`, `node:http`, `node:os`, `node:path`) with zero write/spawn calls and zero FastAPI/Python dependencies in `package.json`. `npx vitest run` passed `5/5` integration tests in `server/__tests__/piBridgePlugin.test.ts`. Live `GET http://127.0.0.1:5199/__pi/health` returned `200 {"ok":true,"piRoot":"C:\\Users\\Isaac\\.gemini\\config\\skills\\ProjectIntelligence","hasProjectsDir":true}`. |
| 5 | Path traversal or invalid project IDs return HTTP `400` and never read outside `ProjectIntelligence/` | ✓ VERIFIED | `resolveSafeProjectDir` (`server/piBridgePlugin.ts:55-76`) enforces `PROJECT_ID_PATTERN` (`/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/`) and `path.relative` confinement. `piBridgePlugin.test.ts` verified `400` for `.secret`, `bad%2Fid`, `bad%5Cid`, `bad/nested`, `..%2F..`, `""`, raw `..`, `.`, `%2e%2e`, `%2e` and `404` for missing projects. Live server `GET http://127.0.0.1:5199/__pi/projects/.secret/registries` returned `400`. |
| 6 | Empty `ProjectIntelligence/Project/` folder renders a clean dark/purple Empty Registry state instead of an error | ✓ VERIFIED | Live `GET http://127.0.0.1:5199/__pi/projects` returned `200 {"projects":[]}`. Headless Edge render (`1440x900`) against live Vite confirmed `"No Registered Projects Yet"` card renders cleanly with matte dark surfaces, restrained purple border/CTA (`Copy Command`), and `registry_manager.py create-project` guidance. Populated state render against temp `PI_DATA_DIR` also confirmed primary purple-bordered summary card, circular category dots, and diagnostics list. |
| 7 | In-browser Shutdown App button sends confirmed `POST /__pi/shutdown` and terminates the local Vite server cleanly | ✓ VERIFIED | `TopBar.tsx:107-147` implements two-step `Shutdown` → `Confirm Exit` / `Cancel` wired via `App.tsx:741-751` → `piClient.ts:54-61` (`POST /__pi/shutdown` with `X-AG-Confirm: shutdown`) → `"AG-CF.Graph Stopped"` screen (`App.tsx:763-780`). Integration tests confirmed `405` on `GET`, `403` without `X-AG-Confirm` or non-localhost `Host`, and `200` + `onShutdown`. Live `POST http://127.0.0.1:5199/__pi/shutdown` returned `200 {"ok":true,"message":"Shutting down AG-CF.Graph"}`, `PROC_EXITED=True EXIT_CODE=0`, and `ORPHAN_NODE_COUNT=0`. |
| 8 | `Launch-AG-CF-Graph.bat` launches the localhost app and opens the browser on Windows | ✓ VERIFIED | `Launch-AG-CF-Graph.bat` checks `where node`, installs `node_modules` if missing, and executes `call npx vite --host 127.0.0.1 --open` from `%~dp0`. Live execution via `cmd.exe /c .\Launch-AG-CF-Graph.bat` (with `BROWSER=none` to suppress desktop popup) served `200` on `http://127.0.0.1:5173/__pi/health` and exited cleanly (`BAT_EXITED=True BAT_EXIT_CODE=0`, `ORPHAN_NODE_COUNT=0`) upon `POST /__pi/shutdown`. |

### Artifacts (3-Level Check: Exists, Substantive, Wired)

| Path | Exists | Substantive | Wired | Notes |
|------|--------|-------------|-------|-------|
| `package.json` | ✓ | ✓ | ✓ | Scripts `dev`, `build`, `test`, `typecheck`; React 19, Vite 8, TypeScript 7, Vitest 5; zero FastAPI/Python deps |
| `tsconfig.json` | ✓ | ✓ | ✓ | Strict TS config (`vite/client`, `vitest/globals`, `node`) |
| `vite.config.ts` | ✓ | ✓ | ✓ | Binds `127.0.0.1:5173`, registers `react()` and `piBridgePlugin()` |
| `index.html` | ✓ | ✓ | ✓ | `#090a0c` body pre-paint background, mounts `/src/main.tsx` |
| `src/styles/tokens.css` | ✓ | ✓ | ✓ | Full `.gsd/DESIGN.md` palette + `.tabular-nums`; imported in `src/main.tsx` |
| `src/types/registry.ts` | ✓ | ✓ | ✓ | Canonical schemas matching `transaction_manager.py` |
| `src/lib/normalizeGraph.ts` | ✓ | ✓ | ✓ | Pure normalizer used by `src/App.tsx` and tested by `normalizeGraph.test.ts` |
| `src/lib/__tests__/normalizeGraph.test.ts` | ✓ | ✓ | ✓ | 5 real behavioral + edge-case specs passing under `vitest` |
| `server/piBridgePlugin.ts` | ✓ | ✓ | ✓ | Read-only `/__pi/*` Connect middleware + confirmed shutdown; wired in `vite.config.ts` |
| `server/__tests__/piBridgePlugin.test.ts` | ✓ | ✓ | ✓ | 5 real `createServer` + `fetch`/`http.request` integration tests passing under `vitest` |
| `src/lib/piClient.ts` | ✓ | ✓ | ✓ | Typed fetch wrappers consumed by `src/App.tsx` |
| `src/components/TopBar.tsx` | ✓ | ✓ | ✓ | `48px` header, circular logo mark, project selector, telemetry pills, 2-step shutdown; rendered in `src/App.tsx` |
| `src/components/ProjectOverview.tsx` | ✓ | ✓ | ✓ | Empty registry card, purple-accented primary summary card, neutral category breakdown with circular dots, diagnostics list; rendered in `src/App.tsx` |
| `src/App.tsx` | ✓ | ✓ | ✓ | Coordinates health/projects/registries loading, stale-request guarding, memoized normalization, and stopped screen |
| `Launch-AG-CF-Graph.bat` | ✓ | ✓ | ✓ | Portable `%~dp0` Windows batch launcher verified live via `cmd.exe` |

### Key Links (Wiring)

| From | To | Via | Status |
|------|----|-----|--------|
| `vite.config.ts` | `server/piBridgePlugin.ts` | `plugins: [react(), piBridgePlugin()]` | ✓ WIRED |
| `src/main.tsx` | `src/styles/tokens.css` | `import './styles/tokens.css'` | ✓ WIRED |
| `src/App.tsx` | `/__pi/health`, `/__pi/projects`, `/__pi/projects/:id/registries`, `/__pi/shutdown` | `src/lib/piClient.ts` | ✓ WIRED |
| `src/App.tsx` | `src/lib/normalizeGraph.ts` | `useMemo(() => normalizeProjectRegistries(bundle), [bundle])` | ✓ WIRED |
| `src/components/TopBar.tsx` | `src/App.tsx` (`handleConfirmShutdown`) | `onConfirmShutdown` after 2-step `Shutdown` → `Confirm Exit` | ✓ WIRED |
| `Launch-AG-CF-Graph.bat` | `vite.config.ts` / Vite CLI | `call npx vite --host 127.0.0.1 --open` | ✓ WIRED |

## Empirical Command Output Summary

- `npx tsc --noEmit` → Exit code `0` (0 TypeScript errors).
- `npm run build` → Exit code `0` (`vite v8.4.4`, `20 modules transformed`, `dist/` built in `309ms`).
- `npx vitest run` → Exit code `0` (`Test Files 2 passed (2)`, `Tests 10 passed (10)`).
- Live Vite check (`127.0.0.1:5199`):
  - `GET /` → `200`, `HAS_TITLE=True`
  - `GET /__pi/health` → `200 {"ok":true,"piRoot":"C:\\Users\\Isaac\\.gemini\\config\\skills\\ProjectIntelligence","hasProjectsDir":true}`
  - `GET /__pi/projects` → `200 {"projects":[]}`
  - `GET /__pi/projects/.secret/registries` → `400`
  - `POST /__pi/shutdown` (no confirm header) → `403`
  - `POST /__pi/shutdown` (`X-AG-Confirm: shutdown`) → `200 {"ok":true,"message":"Shutting down AG-CF.Graph"}`, `PROC_EXITED=True EXIT_CODE=0`, `ORPHAN_NODE_COUNT=0`
- Live `Launch-AG-CF-Graph.bat` check (`cmd.exe /c .\Launch-AG-CF-Graph.bat` with `BROWSER=none`):
  - `GET http://127.0.0.1:5173/__pi/health` → `200`
  - `POST http://127.0.0.1:5173/__pi/shutdown` (`X-AG-Confirm: shutdown`) → `200`, `BAT_EXITED=True BAT_EXIT_CODE=0`, `ORPHAN_NODE_COUNT=0`
- Headless Edge visual renders (`1440x900`) inspected for both Empty Registry state (`empty-state.png`) and Populated Registry state (`populated-state.png`, temp `PI_DATA_DIR` cleaned up with `ORPHANS=0`).

## Anti-Patterns & Observations

- `Select-String` scan across `src/` and `server/` found `0` matches for `TODO|FIXME|XXX|HACK|PLACEHOLDER|coming soon|console.log|fastapi|uvicorn`, and `0` write/spawn calls (`writeFile|mkdir|rm(|unlink|rename|execFile|spawn|child_process`) in `server/`.
- ℹ️ Info: `Launch-AG-CF-Graph.bat` uses LF line endings and `if errorlevel 1` on `call npm install`. Execution via `cmd.exe` succeeds cleanly (`BAT_EXIT_CODE=0`), though `if errorlevel 1` would not catch negative npm error codes (e.g., `-4058` if `package.json` were missing, which cannot occur inside `%~dp0`). Non-blocking.
- ℹ️ Info: `vite build` prints Vite 8's informational notice regarding extensionless `./server/piBridgePlugin` import in `vite.config.ts`. Non-blocking.

## Verdict

**PASSED (`8/8` must-haves verified).** Phase 1 meets all specification, design, lifecycle, and test criteria and is cleared to proceed to Phase 2.
