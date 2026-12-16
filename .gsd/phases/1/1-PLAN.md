---
phase: 1
plan: 1
wave: 1
depends_on: []
files_modified:
  - package.json
  - tsconfig.json
  - vite.config.ts
  - index.html
  - .gitignore
  - src/main.tsx
  - src/App.tsx
  - src/styles/tokens.css
  - src/types/registry.ts
  - src/lib/normalizeGraph.ts
  - src/lib/__tests__/normalizeGraph.test.ts
autonomous: true

must_haves:
  truths:
    - "Vite + React + TypeScript builds cleanly with zero TypeScript errors"
    - "Dark grayscale/black + restrained purple design tokens from .gsd/DESIGN.md are defined as CSS custom properties"
    - "Canonical ProjectIntelligence JSON payloads normalize into deduplicated circular-ready graph nodes, directed edges, and broken-ref/missing-file diagnostics without mutating inputs"
  artifacts:
    - "package.json with react, react-dom, typescript, vite, @vitejs/plugin-react, vitest"
    - "src/styles/tokens.css implementing .gsd/DESIGN.md tokens"
    - "src/types/registry.ts and src/lib/normalizeGraph.ts"
    - "src/lib/__tests__/normalizeGraph.test.ts passing behavioral + negative tests"
---

# Plan 1.1: Vite + React Workspace, Obsidian/Purple Tokens & Canonical Graph Normalizer

<objective>
Scaffold the minimal Vite + React + TypeScript + Vitest workspace, establish the `.gsd/DESIGN.md` dark grayscale/black + restrained purple CSS design tokens, and implement the pure TypeScript canonical `ProjectIntelligence` JSON schema types and circular-graph normalizer.

Purpose: Establish the zero-backend frontend foundation and deterministic canonical-JSON-to-graph pipeline before wiring the local filesystem bridge and shell UI in Plan 1.2.
Output: Compilable React + TypeScript workspace, `src/styles/tokens.css`, `src/types/registry.ts`, `src/lib/normalizeGraph.ts`, and passing unit tests.
</objective>

<context>
Load for context:
- .gsd/SPEC.md
- .gsd/DESIGN.md
- .gsd/phases/1/RESEARCH.md
</context>

<tasks>

<task type="auto">
  <name>Scaffold minimal Vite + React + TypeScript + Vitest workspace &amp; Obsidian/Purple CSS tokens</name>
  <files>
    package.json
    tsconfig.json
    vite.config.ts
    index.html
    .gitignore
    src/styles/tokens.css
    src/main.tsx
    src/App.tsx
  </files>
  <action>
    Create a lean Vite + React + TypeScript project configured strictly for `127.0.0.1` localhost and `.gsd/DESIGN.md` tokens.

    Steps:
    1. Create `package.json` for `ag-cf-graph` (`"type": "module"`) with scripts `dev` (`vite`), `build` (`tsc --noEmit && vite build`), `test` (`vitest run`), and `typecheck` (`tsc --noEmit`). Dependencies: `react`, `react-dom`. DevDependencies: `typescript`, `vite`, `@vitejs/plugin-react`, `vitest`, `@types/react`, `@types/react-dom`, `@types/node`.
    2. Create `tsconfig.json` (`strict: true`, `target: "ES2022"`, `module: "ESNext"`, `moduleResolution: "Bundler"`, `jsx: "react-jsx"`, `types: ["vitest/globals", "node"]`).
    3. Create `vite.config.ts` importing `@vitejs/plugin-react`, binding `server: { host: '127.0.0.1', port: 5173, strictPort: false }`.
    4. Create `index.html` titled `AG-CF.Graph — ProjectIntelligence Monitor` with dark background `#090a0c` to prevent white flash on load.
    5. Create `.gitignore` excluding `node_modules/`, `dist/`, `.vite/`, and `*.local`.
    6. Create `src/styles/tokens.css` implementing all CSS custom properties from `.gsd/DESIGN.md` (`--bg-canvas: #090a0c`, `--bg-rail: #0e1014`, `--bg-panel: #14161b`, `--bg-card: #1a1d24`, `--bg-card-hover: #222630`, `--border-subtle: #252832`, `--border-strong: #323644`, `--text-primary: #f1f3f7`, `--text-secondary: #9499a8`, `--text-muted: #636878`, `--accent-purple: #8b5cf6`, `--accent-purple-strong: #7c3aed`, `--accent-purple-dim`, `--accent-purple-border`, `--status-*`, `--node-*`) plus base reset and `tabular-nums` helper.
    7. Create minimal `src/main.tsx` (importing `./styles/tokens.css`) and placeholder `src/App.tsx` so `vite build` succeeds cleanly.
    8. Run `npm install` via `run_command`.

    AVOID: Adding Tailwind, component libraries, FastAPI, or unused dependencies — follow `ponytail` simplicity.
    USE: Pure CSS custom properties from `.gsd/DESIGN.md` and strict TypeScript.
  </action>
  <verify>
    npx tsc --noEmit
    npm run build
  </verify>
  <done>
    `npm install`, `npx tsc --noEmit`, and `npm run build` all exit with code 0 and generate `dist/`.
  </done>
</task>

<task type="auto">
  <name>Define canonical ProjectIntelligence TypeScript schemas &amp; pure circular-graph normalizer</name>
  <files>
    src/types/registry.ts
    src/lib/normalizeGraph.ts
  </files>
  <action>
    Implement exact TypeScript types matching `transaction_manager.py` and a pure function that normalizes a 6-file canonical project bundle into circular graph nodes, deduplicated directed edges, stats, and diagnostics.

    Steps:
    1. In `src/types/registry.ts`, define:
       - `CollectionCategory = 'pages' | 'components' | 'functionalities' | 'stylesheets' | 'assets'`
       - `NodeCategory = CollectionCategory | 'external'`
       - `FileStatus = 'valid' | 'unverified' | 'missing' | 'virtual'`
       - `ProjectInfo`, `CollectionRegistry<T>`, `PageRecord`, `ComponentRecord`, `FunctionalityRecord`, `StylesheetRecord`, `AssetRecord`, and `ProjectRegistryBundle` (`{ project_info, pages, components, functionalities, stylesheets, assets }`).
       - `ProjectSummary` (`{ id, name, description, root_path, updated_at, counts }`).
       - `GraphNode` (`id`, `label`, `category`, `fileLocation`, `relevantFiles`, `fileStatus`, `inDegree`, `outDegree`, `radius`, `hasAiDescription`, `raw`).
       - `EdgeKind` (`uses_component | uses_functionality | uses_stylesheet | uses_asset | child_component | depends_on | related_stylesheet | external_dep`) and `GraphEdge` (`id`, `source`, `target`, `kind`).
       - `RegistryDiagnostic` (`type: 'broken_reference' | 'missing_file'`, `recordId`, `category`, `targetId?`, `message`).
       - `NormalizedGraph` (`projectInfo`, `nodes`, `edges`, `issues`, `stats`).
    2. In `src/lib/normalizeGraph.ts`, implement `normalizeProjectRegistries(bundle: ProjectRegistryBundle): NormalizedGraph` without mutating `bundle`:
       - Build nodes for all records across `pages`, `components`, `functionalities`, `stylesheets`, `assets`. Flag `fileStatus === 'missing'` in `issues` (`type: 'missing_file'`).
       - Extract edges from forward fields (`components_used`, `functionalities_used`, `stylesheets_used`, `assets_used`, `child_components`, `associated_stylesheets`, `dependencies`, `related_stylesheets`) AND recover any link present only in reverse fields (`pages_using_it` -> `page -> record`, `components_using_it` -> `component -> record`, `components_affected` -> `component -> stylesheet`, `pages_affected` -> `page -> stylesheet`, `components_depending_on_it` -> `dependent -> child`, `pages_depending_on_it` -> `dependent -> page`, `functionalities_depending_on_it` -> `dependent -> functionality`).
       - Deduplicate edges using deterministic key `${source}->${target}:${kind}` (and for symmetric `related_stylesheet`, canonical sorted pair `${min(a,b)}<->${max(a,b)}:related_stylesheet` or directed dedupe so bidirectional mirrors never double-count).
       - Normalize external deps from both `external_dependencies` (`"react"` -> `"ext:react"`) and `dependencies` entries starting with `"ext:"` into deduplicated `category: 'external'` nodes.
       - For any unresolved non-`ext:` target ID, emit a `broken_reference` entry in `issues` instead of crashing or creating phantom internal nodes.
       - Compute `inDegree`, `outDegree`, and clamped circular `radius` (`Math.max(6, Math.min(22, 6 + Math.round(Math.sqrt(inDegree + outDegree) * 2.5)))`) for circular node rendering.

    AVOID: Mutating input JSON objects or throwing on missing optional fields/dangling refs.
    USE: Pure functions, `Map`/`Set` deduplication, and `transaction_manager.py` field names verbatim.
  </action>
  <verify>
    npx tsc --noEmit
  </verify>
  <done>
    `src/types/registry.ts` and `src/lib/normalizeGraph.ts` compile cleanly with `npx tsc --noEmit` (exit code 0).
  </done>
</task>

<task type="auto">
  <name>Write behavioral &amp; edge-case unit tests for canonical graph normalization</name>
  <files>
    src/lib/__tests__/normalizeGraph.test.ts
  </files>
  <action>
    Write Vitest unit tests exercising real canonical 6-file JSON structures against `normalizeProjectRegistries`:

    Steps:
    1. Happy-path multi-registry test (`HomePage` -> `Navbar` -> `useAuth` + `navbar_css` + `logo_svg` + `ext:react`):
       - Populate BOTH forward fields (`HomePage.components_used: ['Navbar']`) and reverse back-pointers (`Navbar.pages_using_it: ['HomePage']`).
       - Assert exact node list, categories, circular `radius >= 6 && radius <= 22`, and **exact single edge** `HomePage->Navbar:uses_component` (no duplicate edge).
       - Assert `inDegree` and `outDegree` match the deduplicated edge list.
    2. External dependency deduplication test:
       - Record has both `external_dependencies: ['react']` and `dependencies: ['ext:react']`.
       - Assert only one `ext:react` external node and one `external_dep` edge exist.
    3. Negative &amp; edge-case tests:
       - Dangling reference `'GhostComponent'` in `components_used` produces a `broken_reference` diagnostic and zero crash.
       - Record with `file_status: 'missing'` produces a `missing_file` diagnostic.
       - Empty project bundle (`records: {}` across all 5 collections) returns `0` nodes, `0` edges, `0` issues.

    AVOID: Tautological assertions (`expect(result).toBeDefined()`) or mocking `normalizeProjectRegistries`.
    USE: Exact assertions on node IDs, edge keys, degree counts, circular radii, and diagnostic records.
  </action>
  <verify>
    npx vitest run
  </verify>
  <done>
    All test cases in `src/lib/__tests__/normalizeGraph.test.ts` pass via `npx vitest run` with 0 failures.
  </done>
</task>

</tasks>

<verification>
After all tasks complete, verify:
- [ ] `npx tsc --noEmit` passes with zero errors
- [ ] `npm run build` produces `dist/` cleanly
- [ ] `npx vitest run` passes all canonical normalizer tests (happy path + negative/edge cases)
</verification>

<success_criteria>
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] Zero FastAPI/Python web server dependencies introduced
</success_criteria>
