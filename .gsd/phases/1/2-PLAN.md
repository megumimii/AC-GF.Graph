---
phase: 1
plan: 2
wave: 2
depends_on:
  - 1
files_modified:
  - server/piBridgePlugin.ts
  - server/__tests__/piBridgePlugin.test.ts
  - vite.config.ts
  - src/lib/piClient.ts
  - src/components/TopBar.tsx
  - src/components/ProjectOverview.tsx
  - src/App.tsx
  - Launch-AG-CF-Graph.bat
autonomous: true

must_haves:
  truths:
    - "Vite local server serves canonical ProjectIntelligence registries read-only from PI_DATA_DIR or ~/.gemini/config/skills/ProjectIntelligence on 127.0.0.1 with zero FastAPI/Python server"
    - "Path traversal or invalid project IDs return HTTP 400 and never read outside ProjectIntelligence/"
    - "Empty ProjectIntelligence/Project/ folder renders a clean dark/purple Empty Registry state instead of an error"
    - "In-browser Shutdown App button sends confirmed POST /__pi/shutdown and terminates the local Vite server cleanly"
    - "Launch-AG-CF-Graph.bat launches the localhost app and opens the browser on Windows"
  artifacts:
    - "server/piBridgePlugin.ts and server/__tests__/piBridgePlugin.test.ts"
    - "src/lib/piClient.ts, src/components/TopBar.tsx, src/components/ProjectOverview.tsx"
    - "Launch-AG-CF-Graph.bat"
---

# Plan 1.2: Zero-Backend Vite Canonical Bridge, Dark/Purple Workbench Shell & Windows Lifecycle

<objective>
Implement the zero-backend Vite local canonical registry bridge (`server/piBridgePlugin.ts`), build the typed frontend client and Obsidian/Purple workbench shell (TopBar, Project Selector, Overview Cards, Empty Registry state, and two-step Shutdown flow), and create the clickable Windows launcher (`Launch-AG-CF-Graph.bat`).

Purpose: Complete Phase 1 end-to-end so a user can double-click `Launch-AG-CF-Graph.bat`, inspect canonical `ProjectIntelligence` projects on `127.0.0.1` in dark charcoal + restrained purple UI, and cleanly terminate the app from the browser.
Output: `server/piBridgePlugin.ts`, integration tests, frontend workbench components, and `Launch-AG-CF-Graph.bat`.
</objective>

<context>
Load for context:
- .gsd/SPEC.md
- .gsd/DESIGN.md
- .gsd/phases/1/RESEARCH.md
- vite.config.ts
- src/styles/tokens.css
- src/types/registry.ts
- src/lib/normalizeGraph.ts
</context>

<tasks>

<task type="auto">
  <name>Build zero-backend Vite canonical registry bridge plugin &amp; filesystem integration tests</name>
  <files>
    server/piBridgePlugin.ts
    server/__tests__/piBridgePlugin.test.ts
    vite.config.ts
  </files>
  <action>
    Create a lightweight Vite plugin using only Node built-in modules (`node:fs/promises`, `node:path`, `node:os`) to expose canonical `ProjectIntelligence/Project/` files read-only under `/__pi/*` and handle clean localhost shutdown.

    Steps:
    1. Create `server/piBridgePlugin.ts` exporting `piBridgePlugin(options?: { piRoot?: string; onShutdown?: () => void }): Plugin`.
       - Resolve `piRoot` via `options?.piRoot ?? process.env.PI_DATA_DIR ?? path.join(os.homedir(), '.gemini', 'config', 'skills', 'ProjectIntelligence')`.
       - Validate `projectId` strictly with `/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/` and verify `path.resolve(projectsRoot, projectId)` stays strictly inside `path.resolve(projectsRoot)`. Return HTTP `400` on invalid ID or traversal (`..`, `/`, `\`, `.hidden`), HTTP `404` if `project_info.json` does not exist.
       - `GET /__pi/health`: return `200 { ok: true, piRoot, hasProjectsDir }`.
       - `GET /__pi/projects`: if `<piRoot>/Project` is missing or empty, return `200 { projects: [] }`; otherwise read each valid project's 6 canonical JSON files and return `{ projects: ProjectSummary[] }` sorted by `name`.
       - `GET /__pi/projects/:projectId/registries`: return `200` with `{ project_info, pages, components, functionalities, stylesheets, assets }` (synthesizing empty `{ schema_version: 1, category, records: {} }` if an optional collection file is missing).
       - `POST /__pi/shutdown`: reject non-POST (`405`), require `req.headers['x-ag-confirm'] === 'shutdown'` and localhost `Host` header (`127.0.0.1` or `localhost`, `403` otherwise), send `200 { ok: true, message: 'Shutting down AG-CF.Graph' }`, and after `120ms` invoke `options?.onShutdown?.()` or close `server.httpServer` and exit cleanly (`server.close()` + `process.exit(0)`).
    2. Register `piBridgePlugin()` inside `vite.config.ts`.
    3. Write real integration tests in `server/__tests__/piBridgePlugin.test.ts`:
       - Create a real temp `PI_DATA_DIR` via `fs.mkdtemp(path.join(os.tmpdir(), 'ag-cf-pi-'))`, start Vite's `createServer` programmatically on `127.0.0.1` port `0`, and issue real `fetch()` calls.
       - Assert: empty `Project/` returns `200 { projects: [] }`; populated sample project returns exact `ProjectSummary` counts and all 6 canonical registries; invalid IDs (`..`, `.secret`, `bad/id`) return `400`; missing project returns `404`; `POST /__pi/shutdown` without `X-AG-Confirm` returns `403`, and with `X-AG-Confirm: shutdown` returns `200` and invokes `onShutdown`. Clean up temp dir and close Vite server in `afterEach`.

    AVOID: Spawning FastAPI/Python HTTP servers or writing to `ProjectIntelligence/Project/*.json`.
    USE: Node built-in `fs/promises`, `path`, `os`, and Vite's built-in `configureServer`.
  </action>
  <verify>
    npx vitest run
  </verify>
  <done>
    All unit and integration tests in `normalizeGraph.test.ts` and `piBridgePlugin.test.ts` pass via `npx vitest run`.
  </done>
</task>

<task type="auto">
  <name>Wire typed frontend client &amp; Dark/Purple Workbench Shell with Project Selector, Empty State &amp; Shutdown Flow</name>
  <files>
    src/lib/piClient.ts
    src/components/TopBar.tsx
    src/components/ProjectOverview.tsx
    src/App.tsx
  </files>
  <action>
    Build the clean, restrained Phase 1 workbench UI strictly matching `.gsd/DESIGN.md` (`anti-ui-slop` &amp; `impeccable` `Operate` mode) and `ponytail` simplicity.

    Steps:
    1. Create `src/lib/piClient.ts` with typed `fetchProjects()`, `fetchProjectRegistries(projectId)`, and `requestShutdown()` (sending `POST /__pi/shutdown` with header `X-AG-Confirm: shutdown`).
    2. Create `src/components/TopBar.tsx`:
       - `48px` `#0e1014` header bar with `1px solid #252832` bottom border.
       - Left: Circular purple node-cluster SVG logo mark (`#8b5cf6`) + `AG-CF.Graph` title.
       - Center/Right: Project `<select>` dropdown, compact `tabular-nums` node/edge/issue telemetry pills, Refresh button, and two-step **Shutdown App** button (`Shutdown` → `Confirm Exit` + `Cancel`) that triggers `requestShutdown()`.
    3. Create `src/components/ProjectOverview.tsx`:
       - Matte charcoal (`#14161b` / `#1a1d24`) telemetry layout with `1px` borders (`#252832`).
       - Reserve purple accent (`--accent-purple-border` / `--accent-purple-dim`) strictly for the primary active Project Summary card; keep category breakdown cards (Pages, Components, Functionalities, Stylesheets, Assets, External) and diagnostics list neutral dark charcoal with circular category dots (`border-radius: 9999px`) matching `--node-*` tokens.
       - When `projects.length === 0`, render a crisp **No Registered Projects Yet** empty-state card explaining how to register a project with `registry_manager.py create-project` (with a copy button).
    4. Wire `src/App.tsx`: load projects on mount, auto-select first project if present, fetch its canonical registries, normalize via `normalizeProjectRegistries`, handle loading/error states cleanly, and transition to a calm dark `"AG-CF.Graph Stopped — Local server terminated. You can close this browser tab."` screen once shutdown succeeds.

    AVOID: Purple background washes across every card, multi-stop SaaS gradients, heavy drop shadows, or rectangular graph node previews.
    USE: Circular indicators (`border-radius: 50%`), `tabular-nums` alignment, matte dark grays, and restrained purple accents on logo + primary card only.
  </action>
  <verify>
    npx tsc --noEmit
    npm run build
    npx vitest run
  </verify>
  <done>
    `npx tsc --noEmit`, `npm run build`, and `npx vitest run` all pass with zero errors.
  </done>
</task>

<task type="auto">
  <name>Create clickable Windows launcher (Launch-AG-CF-Graph.bat) &amp; verify live startup/shutdown lifecycle</name>
  <files>
    Launch-AG-CF-Graph.bat
  </files>
  <action>
    Create the clickable Windows batch launcher and empirically verify live localhost `/__pi/health` and confirmed `POST /__pi/shutdown` termination.

    Steps:
    1. Create `Launch-AG-CF-Graph.bat` in the workspace root:
       - `@echo off` and `cd /d "%~dp0"`
       - Verify `where node >nul 2>nul`; if missing, print a clear message and `pause` before exiting with code 1.
       - If `not exist node_modules`, run `call npm install`.
       - Print `[AG-CF.Graph] Starting localhost workbench at http://127.0.0.1:5173 ...` and launch `call npx vite --host 127.0.0.1 --open`.
    2. Verify end-to-end live lifecycle via PowerShell:
       - Start `npx vite --host 127.0.0.1 --port 5199` as a background process, wait for `http://127.0.0.1:5199/__pi/health` to return `ok: true`, then send `POST http://127.0.0.1:5199/__pi/shutdown` with `X-AG-Confirm: shutdown` and confirm the HTTP response is `200` and the Vite process exits cleanly.

    AVOID: Hardcoding absolute user paths inside `Launch-AG-CF-Graph.bat` (`%~dp0` keeps it portable) or leaving orphaned background `node` processes running after verification.
    USE: Relative `%~dp0`, clean error handling, and captured live HTTP health + shutdown verification output.
  </action>
  <verify>
    Test-Path .\Launch-AG-CF-Graph.bat
  </verify>
  <done>
    `Launch-AG-CF-Graph.bat` exists, passes syntax review, and live Vite `/__pi/health` + confirmed `POST /__pi/shutdown` lifecycle is empirically verified with clean process exit.
  </done>
</task>

</tasks>

<verification>
After all tasks complete, verify:
- [ ] `npx tsc --noEmit` and `npm run build` pass
- [ ] `npx vitest run` passes all unit and bridge integration tests
- [ ] Live `GET /__pi/health` returns `200 { ok: true }` and `POST /__pi/shutdown` terminates Vite cleanly
- [ ] `Launch-AG-CF-Graph.bat` is present and ready for one-click launch
</verification>

<success_criteria>
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Ready for Phase 2 circular-node WebGL graph canvas
</success_criteria>
