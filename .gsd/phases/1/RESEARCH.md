# Phase 1 Research — Foundation, Canonical Registry Bridge & App Lifecycle

> **Phase:** 1  
> **Discovery Level:** Level 1–2 (Verified canonical `ProjectIntelligence` schemas, host runtime versions, and Vite local bridge behavior)  
> **Date:** 2026-12-17

---

## 1. Verified Host Runtime & Environment

- **Node.js:** `v22.18.0` (supports native `fetch`, `node:fs/promises`, `node:path`, `node:os`, `node:child_process`)
- **npm:** `10.9.3`
- **Python:** `3.13.14` (available for `ProjectIntelligence/scripts/*.py` CLI invocations in later phases)
- **OS / Shell:** Windows (PowerShell 5.1 — shell commands must NOT chain with `&&` or `||`)
- **Canonical `ProjectIntelligence` Data Store:** `C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence` (`~/.gemini/config/skills/ProjectIntelligence`)
  - Both `Project/` and `backups/` currently exist and contain `0` registered projects. Empty-directory handling on initial load is therefore mandatory from day 1.

---

## 2. Verified Canonical `ProjectIntelligence` Registry Schemas

Source: `C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\transaction_manager.py` (lines 33–103, 274–463).

### 2.1 File Layout per Project (`Project/<ProjectID>/`)
Each registered project has 6 canonical JSON files:
1. **`project_info.json`** — **Flat top-level object** (NOT wrapped in `records: {}`):
   - `schema_version`: `1`
   - `id`, `name`, `root_path`, `description`
   - `languages`: `string[]`
   - `frameworks`: `string[]`
   - `entry_points`: `string[]`
   - `directory_structure`: `Record<string, unknown>`
   - `coding_conventions`: `string[]`
   - `architectural_decisions`: `string[]`
   - `development_instructions`: `Record<string, unknown>`
   - `scanner_config`: `{ exclude_dirs, page_dirs, component_dirs, functionality_dirs, style_dirs, asset_dirs }`
   - `updated_at`: ISO-8601 UTC string
2. **Collection Files (`pages.json`, `components.json`, `functionalities.json`, `stylesheets.json`, `assets.json`)** — Wrapped envelope:
   ```json
   {
     "schema_version": 1,
     "category": "pages | components | functionalities | stylesheets | assets",
     "records": {
       "<record_id>": { ... }
     }
   }
   ```

### 2.2 Identifier & Path Rules
- `PROJECT_ID_PATTERN`: `/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/` (cannot be `.` or `..`)
- `RECORD_ID_PATTERN`: `/^[A-Za-z0-9_][A-Za-z0-9._:/-]{0,199}$/` (cannot start with reserved `ext:`)
- External package references appear either inside `external_dependencies: string[]` (bare package name, e.g. `"react"`) OR inside `dependencies: string[]` prefixed with `"ext:"` (e.g. `"ext:react"`).

### 2.3 Exact Record Fields by Collection Category
- **`pages`**: `id`, `name`, `file_location`, `description`, `components_used`, `functionalities_used`, `stylesheets_used`, `assets_used`, `dependencies`, `external_dependencies`, `pages_depending_on_it`, `implementation_notes`, `auto_discovered`, `file_hash`, `file_status` (`valid | unverified | missing`)
- **`components`**: `id`, `name`, `file_location`, `description`, `props` (`dict | list`), `child_components`, `dependencies`, `external_dependencies`, `components_depending_on_it`, `pages_using_it`, `functionalities_used`, `associated_stylesheets`, `css_classes`, `css_variables`, `assets_used`, `implementation_notes`, `auto_discovered`, `file_hash`, `file_status`
- **`functionalities`**: `id`, `name`, `type`, `description`, `relevant_files` (`string[]`), `dependencies`, `external_dependencies`, `functionalities_depending_on_it`, `pages_using_it`, `components_using_it`, `api_endpoints`, `database_entities`, `implementation_notes`, `auto_discovered`, `file_hashes` (`Record<string, string>`), `file_status` (`valid | unverified | missing | virtual`)
- **`stylesheets`**: `id`, `name`, `file_location`, `description`, `components_affected`, `pages_affected`, `css_selectors`, `css_variables`, `potential_overrides`, `related_stylesheets`, `styling_methodology`, `implementation_notes`, `auto_discovered`, `file_hash`, `file_status`
- **`assets`**: `id`, `name`, `file_location`, `asset_type`, `description`, `components_using_it`, `pages_using_it`, `implementation_notes`, `auto_discovered`, `file_hash`, `file_status`

### 2.4 Bidirectional Relationship Pairs (Edge Deduplication)
`transaction_manager.py:57-65` & `69-102` maintain bidirectional arrays across files:
- `pages.components_used` ↔ `components.pages_using_it`
- `pages.functionalities_used` ↔ `functionalities.pages_using_it`
- `pages.stylesheets_used` ↔ `stylesheets.pages_affected`
- `pages.assets_used` ↔ `assets.pages_using_it`
- `components.functionalities_used` ↔ `functionalities.components_using_it`
- `components.associated_stylesheets` ↔ `stylesheets.components_affected`
- `components.assets_used` ↔ `assets.components_using_it`
- Intra-category pairs:
  - `components.child_components` ↔ `components.components_depending_on_it`
  - `pages.dependencies` ↔ `pages.pages_depending_on_it`
  - `functionalities.dependencies` ↔ `functionalities.functionalities_depending_on_it`
  - `stylesheets.related_stylesheets` (symmetric)

**Design Implication:** When normalizing into a directed graph, forward fields (`components_used`, `functionalities_used`, `stylesheets_used`, `assets_used`, `child_components`, `associated_stylesheets`, `dependencies`) define `source -> target`, while reverse back-pointer arrays (`pages_using_it`, `components_using_it`, `components_affected`, `pages_affected`, `components_depending_on_it`, `pages_depending_on_it`, `functionalities_depending_on_it`) must recover any one-way link in the reverse direction (`dependent -> record`) and **deduplicate** by `${source}->${target}:${kind}` so bidirectional pairs never create duplicate edges.

---

## 3. Zero-Backend Vite Local Bridge Pattern

- Vite's `configureServer(server)` hook attaches Connect middleware for `/__pi/*` directly inside the single `vite` process (`host: '127.0.0.1'`).
- Uses only Node built-in modules (`node:fs/promises`, `node:path`, `node:os`), requiring zero extra server frameworks.
- Resolves canonical root via `options?.piRoot ?? process.env.PI_DATA_DIR ?? path.join(os.homedir(), '.gemini', 'config', 'skills', 'ProjectIntelligence')` so tests can pass isolated temporary directories via `PI_DATA_DIR` or plugin options without touching global user data.
- `POST /__pi/shutdown` verifies `req.headers['x-ag-confirm'] === 'shutdown'` and localhost `Host` header before returning `200` and closing `server.close()` (and exiting cleanly in non-test CLI runs).
