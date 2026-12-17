# Phase 5 Research — UI Craft Audit, Scale Verification & Release Polish

> Discovery baseline for `AG-CF.Graph` Phase 5 (`REQ-13` & v1.0 release readiness).
> Verified directly against current workspace source files, CSS tokens, tests, and launcher scripts.

---

## 1. UI Craft & Design System Baseline (`anti-ui-slop`, `impeccable` Operate Mode, `.gsd/DESIGN.md`)

- **Surface Mode**: `Operate` — dense, scannable, calm developer telemetry workbench where precision, legibility, and restraint outrank decoration.
- **Automated CSS Scan Results (`src/styles/workbench.css`, 2,907 lines; `src/styles/tokens.css`, 86 lines)**:
  - Zero `backdrop-filter` / glassmorphism blur rules.
  - Zero heavy drop-shadow slop (only crisp `2px` focus rings `box-shadow: 0 0 0 2px var(--accent-purple-dim)`).
  - Zero multi-stop SaaS gradients (only subtle `1px` architectural grid lines on the canvas background).
  - **Audit targets for Plan 5.1**:
    1. Run `project_scanner.py AG-CF.Graph --reconcile --dry-run --json` to leverage `ProjectIntelligence`'s new CSS classname analyzer to spot potentially unused selectors in `src/styles/workbench.css` (accounting for dynamic `className` bindings).
    2. Review all 4 views (`Graph`, `Overview`, `Backups & Rollback`, `Import / Export`), 4 lenses (`Architecture`, `Blast Radius`, `CSS Cascade`, `Health`), `NodeInspector`, and `TelemetryDrawer` against `C:\Users\Isaac\.gemini\config\skills\impeccable\reference\craft-floor.md` and `.gsd/DESIGN.md` (`<8%` purple budget, strictly circular nodes, WCAG-AA contrast on solid status badges, clean focus states, zero overflow at `1440×900` and `1024×768`).

---

## 2. Ponytail Refactor Scope (High-Value Simplification Only)

Line-count audit of `src/` and `server/`:
- `src/styles/workbench.css`: 2,907 lines — prune confirmed dead/duplicate selectors uncovered during the UI audit.
- `src/App.tsx`: 1,534 lines — violates "Avoid Very Long Files". Extract two cohesive, self-contained hooks without introducing unnecessary wrappers:
  - `src/hooks/usePiHealth.ts` — owns validation, drift check, incremental scan, debounced health refresh timer, and operations log state/handlers.
  - `src/hooks/usePiBackups.ts` — owns backup listing, snapshot loading, backup creation, atomic rollback, and scanner reconcile preview/apply state/handlers.
- **Explicitly skipped (`ponytail` YAGNI)**: Do not rewrite already-tested, self-contained libraries (`src/lib/registryPortability.ts`, `server/piScripts.ts`) unless a concrete bug is discovered.

---

## 3. Scale Stress & Windows Lifecycle Verification Gaps

- **High-Scale Stress (`SPEC` Success Criterion #2)**:
  - Existing `src/lib/__tests__/graphEngine.test.ts` benchmarks `buildGraphologyGraph` on synthetic pre-normalized nodes (2,500 nodes / 5,000 edges).
  - Plan 5.2 adds `src/lib/__tests__/scaleStress.test.ts` exercising the **full client pipeline** from a realistic 2,500-node / 5,000-edge `ProjectRegistryBundle` through `normalizeProjectRegistries` → `buildGraphologyGraph` (`tiered` & `radial`) → `computeBlastRadius` → `analyzeCssCascade` → `searchGraphNodes` → `reduceNodeAttributes`/`reduceEdgeAttributes` → `.md` export/import round-trip.
- **Windows Launcher & Clean Shutdown (`SPEC` Success Criteria #1 & #3)**:
  - `Launch-AG-CF-Graph.bat` (24 lines) verifies `node`, runs `npm install` if `node_modules` is absent, and launches `npx vite --host 127.0.0.1 --open`.
  - Plan 5.2 adds `server/__tests__/lifecycleE2E.test.ts` booting a real `127.0.0.1` HTTP-bound Vite dev server (ephemeral port) verifying `< 5s` startup, `/__pi/health`, `/__pi/projects`, `< 1s` watcher broadcast on external JSON write, `403` on unconfirmed shutdown, and `200` clean shutdown with zero leaked watchers/timers.

---

## 4. Release Polish Scope

- `README.md` does not currently exist (`Test-Path README.md === False`). Plan 5.3 authors a crisp v1.0 `README.md`, runs all TypeScript + Vitest + Vite build + Python `unittest` suites, reconciles & validates `AG-CF.Graph` in `ProjectIntelligence`, and finalizes `update-logs.md`.
