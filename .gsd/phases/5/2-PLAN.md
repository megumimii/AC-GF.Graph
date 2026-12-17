---
phase: 5
plan: 2
wave: 1
depends_on: []
gap_closure: false
files_modified:
  - src/lib/__tests__/scaleStress.test.ts
  - server/__tests__/lifecycleE2E.test.ts
  - Launch-AG-CF-Graph.bat
autonomous: true

must_haves:
  truths:
    - "A realistic 2,500-node / 5,000-edge synthetic ProjectRegistryBundle passes full-pipeline stress benchmarks (normalizeProjectRegistries, buildGraphologyGraph tiered & radial with strictly circular radii 6..22, computeBlastRadius, analyzeCssCascade, searchGraphNodes, Sigma reducers, and .md export/import round-trip) within interactive timing budgets"
    - "A real HTTP-bound 127.0.0.1 Vite server running piBridgePlugin boots in under 5 seconds, serves /__pi/health and /__pi/projects, broadcasts pi:registry-changed in under 1 second on external JSON writes, rejects unconfirmed shutdown with 403, and cleanly shuts down on confirmed POST /__pi/shutdown with zero leaked timers/watchers"
    - "Launch-AG-CF-Graph.bat is verified for Windows Node checks, 127.0.0.1 binding, errorlevel propagation, and clean exit"
  artifacts:
    - "src/lib/__tests__/scaleStress.test.ts"
    - "server/__tests__/lifecycleE2E.test.ts"
  key_links:
    - "scaleStress.test.ts exercises normalizeGraph, graphLayout, blastRadius, cssCascade, graphQuery, sigmaRenderers, and registryPortability end-to-end on a 2,500-node canonical bundle"
    - "lifecycleE2E.test.ts tests real HTTP socket requests against piBridgePlugin bound to 127.0.0.1"
---

# Plan 5.2: 2,500-Node Full-Pipeline Stress Verification & Windows Localhost Lifecycle E2E Tests

## Objective
Provide empirical, repeatable test proof for `SPEC.md` Success Criteria #1 (Windows launcher + `< 5s` startup + clean Shutdown), #2 (`2,000+` circular nodes / `4,000+` edges smooth across all lenses and reducers), and #3 (`< 1s` real-time registry watcher updates).

## Context
- .gsd/SPEC.md
- .gsd/phases/5/RESEARCH.md
- Launch-AG-CF-Graph.bat
- src/lib/__tests__/graphEngine.test.ts
- server/__tests__/piBridgePlugin.test.ts
- server/__tests__/piLiveAndScripts.test.ts

## Tasks

<task type="auto">
  <name>Add 2,500-Node / 5,000-Edge Full-Pipeline Scale Stress Test</name>
  <files>
    src/lib/__tests__/scaleStress.test.ts
  </files>
  <action>
    Create `src/lib/__tests__/scaleStress.test.ts` that builds a realistic canonical `ProjectRegistryBundle` with `2,500` total records across `pages` (200), `components` (1,100), `functionalities` (800), `stylesheets` (200 with shared CSS variables & selectors), and `assets` (200) wired with `>= 5,000` directed relationships:
    1. Measure and assert `normalizeProjectRegistries(bundle)` completes cleanly (`< 1500ms`) with `nodes.length >= 2500`, `edges.length >= 5000`, every node circular radius clamped to `6..22`, and `0` broken references.
    2. Measure and assert `buildGraphologyGraph(normalized, 'tiered')` and `buildGraphologyGraph(normalized, 'radial')` each complete in `< 1000ms` with finite, collision-free `(x, y)` coordinates.
    3. Measure and assert `computeBlastRadius(nodes, edges, targetId, { direction: 'reverse', maxHops: 'all' })`, `analyzeCssCascade(normalized)`, and `searchGraphNodes(nodes, 'Component_500')` each complete well within interactive budgets (`< 500ms`) and return exact expected results (plus negative query `searchGraphNodes(nodes, 'nonexistent_xyz_999')` returning `[]`).
    4. Run `reduceNodeAttributes` across all 2,500 nodes and `reduceEdgeAttributes` across all edges under an active Blast Radius overlay (`< 500ms`), verifying highlighted nodes remain visible and dimmed nodes keep circular styling without mutating original node attributes.
    5. Verify `exportRegistryToMarkdown(bundle)` → `parseImportedRegistry(md)` round-trips losslessly (`mode === 'exact'`, exact record count preserved).
  </action>
  <verify>
    npx vitest run src/lib/__tests__/scaleStress.test.ts
  </verify>
  <done>
    `scaleStress.test.ts` passes all 2,500-node / 5,000-edge full-pipeline timing and correctness assertions.
  </done>
</task>

<task type="auto">
  <name>Add Real 127.0.0.1 HTTP Lifecycle &amp; Watcher Latency E2E Tests and Verify Windows Launcher</name>
  <files>
    server/__tests__/lifecycleE2E.test.ts
    Launch-AG-CF-Graph.bat
  </files>
  <action>
    1. Create `server/__tests__/lifecycleE2E.test.ts` using a temporary `piRoot` directory containing a valid registered project:
       - Boot a real HTTP-listening Vite server (`host: '127.0.0.1'`, `port: 0`, `strictPort: false`, `piBridgePlugin({ piRoot, watchDebounceMs: 40, onShutdown })`), measuring startup duration and asserting `< 5000ms` and bound address `127.0.0.1`.
       - Issue real `fetch()` HTTP requests over `http://127.0.0.1:<port>/__pi/health`, `/__pi/projects`, and `/__pi/projects/<id>/registries` verifying `200` responses and exact bundle data.
       - Spy on `server.ws.send`, write an update to `<tempPiRoot>/Project/<id>/pages.json`, and assert `pi:registry-changed` fires in `< 1000ms` carrying the updated project ID (while ignoring a `.pages.json.tmp` staging write).
       - Verify `POST /__pi/shutdown` without `X-AG-Confirm: shutdown` returns `403`, and with `X-AG-Confirm: shutdown` returns `200` and invokes `onShutdown` cleanly; verify `server.close()` completes cleanly with no post-close events.
    2. Audit `Launch-AG-CF-Graph.bat`: verify it uses `setlocal`, `cd /d "%~dp0"`, checks `where node`, binds `--host 127.0.0.1 --open`, and propagates `%errorlevel%`. Only edit `Launch-AG-CF-Graph.bat` if a concrete Windows bug is found (otherwise leave untouched per `ponytail`).
  </action>
  <verify>
    npx vitest run server/__tests__/lifecycleE2E.test.ts
  </verify>
  <done>
    `lifecycleE2E.test.ts` passes all real HTTP `127.0.0.1` startup, watcher latency (`< 1s`), security rejection (`403`), and clean shutdown assertions.
  </done>
</task>

## Success Criteria
- [ ] `src/lib/__tests__/scaleStress.test.ts` proves smooth 2,500-node / 5,000-edge execution across the full client pipeline.
- [ ] `server/__tests__/lifecycleE2E.test.ts` proves `< 5s` localhost boot, `< 1s` watcher updates, and clean confirmed shutdown.
