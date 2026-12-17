---
name: project-intelligence
description: >-
  External persistent architectural memory and dependency registry for software projects.
  Use at the start of coding tasks, refactoring, debugging, CSS investigation, or feature
  implementation to retrieve targeted metadata on pages, components, functionalities,
  stylesheets, assets, and dependency blast radius with minimal context tokens, and after
  code changes to keep project registries synchronized and validated.
---

# Project Intelligence — Agent Operating Manual

Project Intelligence maintains an external, persistent JSON knowledge base across six interconnected registries (`project_info`, `pages`, `components`, `functionalities`, `stylesheets`, `assets`) so you spend your context window on implementation rather than repeatedly scanning project directories.

## Golden Rules

1. **Never manually edit registry JSON files** inside `Project/<ProjectID>/`. Always use the Python CLI scripts so bidirectional relationships, cascading updates, backups, and atomic writes remain intact.
2. **Default to Level 1 retrieval** (`--level 1`) and escalate (`--level 2`, `3`, `4`) only for the specific records you need. Use `batch-get` instead of repeated single `get` calls.
3. **Source code is ALWAYS authoritative.** Never blindly trust stale metadata if actual source files disagree.
4. **Registry deletion never deletes physical source files.** Always perform registry updates and source-file changes as distinct, explicit steps.

## Script Locations

Resolve `<PI_SCRIPTS>` to the skill's `scripts/` folder:
- Global Antigravity path: `~/.gemini/config/skills/ProjectIntelligence/scripts`
- Cross-agent junction path: `~/.agents/skills/ProjectIntelligence/scripts`

All scripts resolve the `ProjectIntelligence/` data root automatically regardless of your current working directory.

| Script | Responsibility |
|--------|----------------|
| `registry_manager.py` | Central CLI: project lifecycle, search, 4-level get/batch-get, register, update, cascading rename/move/delete, relationships, export, scan, validate |
| `dependency_analyzer.py` | Direct, reverse, and transitive dependency walks; page, component, stylesheet, functionality, and asset impact reports |
| `project_scanner.py` | Initial discovery, SHA-256 incremental scanning, stale/unregistered file detection without overwriting AI descriptions |
| `registry_validator.py` | Read-only consistency checks (missing files, invalid refs, broken types, duplicate IDs, bidirectional mismatches, undeclared imports) |
| `transaction_manager.py` | Manual backups, backup listing, atomic rollback, and transaction operation logs |

---

## Mandatory Workflows

### 1. Starting a Task

1. **Identify the active project** by matching your current workspace root against registered projects:
   ```bash
   python "<PI_SCRIPTS>/registry_manager.py" list-projects
   ```
   *(If the project is not yet registered, initialize it first — see "Initializing a Project Registry" below.)*
2. **Read compact project context** (`project_info` at Level 2 or 3):
   ```bash
   python "<PI_SCRIPTS>/registry_manager.py" get <ProjectID> project_info --level 3
   ```
3. **Query the registry** for records relevant to the user's request (`search`, `related`, or `dependency_analyzer.py`).
4. **Retrieve only necessary metadata** using `--level 1` (default) or `--level 2`/`3` via `batch-get`.
5. **Inspect only the actual source files** identified by the registry. Do **not** scan the entire codebase at the start of every task.

### 2. Modifying Existing Code

1. **Query the appropriate registry** (`pages`, `components`, `functionalities`, `stylesheets`, or `assets`) to locate target records.
2. **Identify relevant files and blast radius** using `related` or `dependency_analyzer.py <type>-impact`:
   ```bash
   python "<PI_SCRIPTS>/dependency_analyzer.py" component-impact <ProjectID> <ComponentID>
   ```
3. **Inspect the actual source implementation** of the target files.
4. **Implement the requested code modification.**
5. **Update affected registry metadata** (`update`, `add-rel`, `remove-rel`, or `scan --incremental` to refresh file hashes and detected imports while keeping descriptions intact).
6. **Validate relationships:**
   ```bash
   python "<PI_SCRIPTS>/registry_manager.py" validate <ProjectID>
   ```

### 3. Creating New Code

1. **Check whether equivalent functionality or UI components already exist:**
   ```bash
   python "<PI_SCRIPTS>/registry_manager.py" search <ProjectID> all <keyword>
   ```
2. **Implement the requested feature** in the project's source tree.
3. **Add a leading metadata header** at the top of every newly created non-asset source/stylesheet file (within the first 40 lines, after any `#!` shebang or `'use client';`/`'use server';`/`'use strict';` directive) so `project_scanner.py` classifies and seeds it accurately:
   ```ts
   /*
   @type: component
   @description: Concise one-line summary of what this file does.
   */
   ```
   - Supported comment styles: `/* ... */`, `<!-- ... -->`, `//`, or `#`.
   - Required `@type:` value (must match `scanner_config.type_map`): `page`, `component`, `hook`, `utility`, `context`, `service`, `middleware`, `route`, `controller`, `model`, `config`, `style`, or `other`.
4. **Register new records** (`register` with JSON `--data` or `--data-file`), supplying rich semantic `description`, `props`, `api_endpoints`, or `implementation_notes`.
5. **Register relationships** (either directly inside the `--data` payload's relationship arrays or via `add-rel`); bidirectional reverse fields synchronize automatically.
6. **Update affected existing records** if needed (e.g., notes or overrides).
7. **Validate the registry:**
   ```bash
   python "<PI_SCRIPTS>/registry_manager.py" validate <ProjectID>
   ```

### 4. Deleting or Renaming Code

1. **Query the registry** to confirm the target record ID and file location.
2. **Analyze dependencies** (`dependency_analyzer.py reverse <ProjectID> <ID>` or `transitive --direction incoming`).
3. **Generate an impact report with `--dry-run`:**
   ```bash
   python "<PI_SCRIPTS>/registry_manager.py" rename <ProjectID> components OldBtn NewBtn --new-file src/components/NewBtn.tsx --dry-run
   # or for deletion:
   python "<PI_SCRIPTS>/registry_manager.py" delete <ProjectID> components OldBtn --cascade --dry-run
   ```
4. **Perform actual source-code modifications** (rename/move/update imports or delete the physical file in the project workspace).
5. **Execute the cascading registry operation:**
   ```bash
   python "<PI_SCRIPTS>/registry_manager.py" rename <ProjectID> components OldBtn NewBtn --new-file src/components/NewBtn.tsx
   # or for deletion:
   python "<PI_SCRIPTS>/registry_manager.py" delete <ProjectID> components OldBtn --cascade --yes
   ```
6. **Validate all affected records:**
   ```bash
   python "<PI_SCRIPTS>/registry_manager.py" validate <ProjectID>
   ```

### 5. Handling Registry Inconsistencies

**The source code is ALWAYS authoritative.** If registry metadata contradicts actual files:

1. **Inspect the relevant source files** on disk.
2. **Determine the true structure and relationships.**
3. **Synchronize the registry** via `scan <ProjectID> --incremental` (for structural/import drift) and `update` / `add-rel` / `remove-rel` / `move-file` (for semantic or path corrections).
4. **Continue implementation** only after the registry reflects reality.

---

## Task-Specific Operating Reference

### Initializing a Project Registry

Register a project and automatically discover its initial file graph:
```bash
python "<PI_SCRIPTS>/registry_manager.py" create-project <ProjectID> \
  --root-path "/abs/path/to/repo" \
  --name "Human Project Name" \
  --description "Short architectural summary" \
  --scan
```
After initial scan, enrich `project_info` (`coding_conventions`, `architectural_decisions`, `development_instructions`) and add semantic descriptions to core records using `update`.

### Progressive Retrieval Levels (`--level 1..4`)

- `--level 1` *(Default)*: `id`, `category`, `name`, `file_location` / `relevant_files`, short `description`.
- `--level 2`: Adds interface & local metadata (`props`, `child_components`, `dependencies`, `api_endpoints`, `database_entities`, `css_selectors`, `css_variables`, `styling_methodology`).
- `--level 3`: Adds full cross-registry relationship lists (`pages_using_it`, `components_depending_on_it`, `components_affected`, `functionalities_used`, `assets_used`).
- `--level 4`: Complete record including `implementation_notes`, `file_status`, `file_hash`, and project `architectural_context`.

Batch retrieval example (single process invocation):
```bash
python "<PI_SCRIPTS>/registry_manager.py" batch-get <ProjectID> components Navbar CustomButton Modal --level 2
# Cross-category batch lookup:
python "<PI_SCRIPTS>/registry_manager.py" batch-get <ProjectID> all components:Navbar functionalities:useAuth --level 2
```

### Locating Components & Functionalities

```bash
# Search components by ID, name, path, or description
python "<PI_SCRIPTS>/registry_manager.py" search <ProjectID> components Button

# Search backend/logic hooks, services, auth, or API utilities
python "<PI_SCRIPTS>/registry_manager.py" search <ProjectID> functionalities auth --level 2

# Filter search to records directly connected to a specific page or component
python "<PI_SCRIPTS>/registry_manager.py" search <ProjectID> all --related-to DashboardPage
```

### Investigating CSS & Styling Issues

Instead of scanning every stylesheet in the project:
1. Check the target component or page at `--level 2` or `--level 3` to view `associated_stylesheets`, `css_classes`, and `css_variables`.
2. Inspect stylesheet impact and override risks:
   ```bash
   python "<PI_SCRIPTS>/dependency_analyzer.py" stylesheet-impact <ProjectID> global_css
   ```
3. Search stylesheets by selector, variable, or description:
   ```bash
   python "<PI_SCRIPTS>/registry_manager.py" get <ProjectID> stylesheets button_css --level 4
   ```

### Registering & Updating Records (JSON Input)

Pass inline JSON (`--data '{...}'`), a file (`--data-file payload.json` or `--data @payload.json`), or stdin (`--data -`). In Windows PowerShell, prefer `--data -` (piped stdin) or `--data-file` for complex nested JSON to avoid quote-escaping issues.

```bash
# Register a component (bidirectional links to functionalities/stylesheets/pages auto-sync!)
python "<PI_SCRIPTS>/registry_manager.py" register <ProjectID> components --data '{
  "id": "SearchBar",
  "name": "Search Bar",
  "file_location": "src/components/SearchBar.tsx",
  "description": "Debounced search input with clear button",
  "props": {"query": "Current query string", "onSearch": "Debounced callback"},
  "functionalities_used": ["useDebounce"],
  "associated_stylesheets": ["search_bar_css"]
}'

# Move a file path across all 6 registries
python "<PI_SCRIPTS>/registry_manager.py" move-file <ProjectID> src/components/SearchBar.tsx src/components/ui/SearchBar.tsx
```

### Metadata Ownership During Maintenance Scans

- **Automatic Metadata** (refreshed by `scan --incremental`, `--full`, or `--reconcile --apply`): `file_location`, `relevant_files`, `file_hash`, `file_status`, detected imports/relationships, `css_selectors`, `css_variables`, `css_classes`, detected prop keys, route decorators, and empty `description` fields seeded from `@type:` / `@description:` file headers.
- **AI-Maintained Metadata** (**never** overwritten by `scan`): non-empty `description`, `implementation_notes`, `props` descriptions, `architectural_decisions`, `coding_conventions`, `development_instructions`, `potential_overrides`, `database_entities`.

### Reconciliation, Header Classification & Targeted Context

- **Reconcile & Drift Preview:** Preview unregistered/missing files, changed `@type:` classifications, pruned imports/CSS classes, broken local imports, and circular dependencies with `project_scanner.py <ProjectID> --reconcile --dry-run`; commit atomically with `--reconcile --apply` (add `--prune-missing` to remove missing-on-disk records without touching source files, or `--require-headers` to require valid `@type:`/`@description:` leading comment headers).
- **Compact Context & Cycle Checks:**
  ```bash
  python "<PI_SCRIPTS>/dependency_analyzer.py" context <ProjectID> <RecordID> --json
  python "<PI_SCRIPTS>/dependency_analyzer.py" cycles <ProjectID> --json
  ```

### Recovery & Rollback

Every modifying transaction automatically backs up prior state and verifies integrity before atomic swap. To inspect logs or roll back the latest transaction:
```bash
python "<PI_SCRIPTS>/transaction_manager.py" logs --project <ProjectID>
python "<PI_SCRIPTS>/transaction_manager.py" rollback <ProjectID>
```
