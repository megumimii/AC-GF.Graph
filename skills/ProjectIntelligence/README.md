# Project Intelligence

**Project Intelligence** is a zero-dependency, Python Standard Library AI Agent Skill that provides an external, persistent architectural memory for software projects.

Instead of burning context tokens repeatedly walking directory trees, reading entire source files, and rediscovering component/stylesheet/service dependencies on every turn, coding agents query compact, multi-level metadata from six interconnected JSON registries and inspect only the exact files relevant to their task.

---

## 1. System Overview

- **Pure Python + JSON**: Built exclusively with Python 3 Standard Library (`json`, `pathlib`, `argparse`, `copy`, `tempfile`, `os.replace`, `hashlib`, `re`, `shutil`). No SQLite, external databases, servers, or third-party packages.
- **Multi-Project Isolation**: Each registered codebase lives in its own `Project/<ProjectID>/` folder while keeping actual project source code completely outside `ProjectIntelligence/`.
- **Token-First Retrieval**: Four progressive detail levels (`--level 1` through `--level 4`), defaulting to compact Level 1 summaries, plus single-invocation `batch-get` and scoped impact analysis.
- **Automatic Bidirectional & Cascading Integrity**: Renaming, moving, linking, or deleting a record automatically updates and validates all incoming and outgoing references across all six JSON files in memory before committing atomically.
- **Physical File Safety**: Deleting a registry record or project registry **never** deletes actual source code, CSS, or asset files.

---

## 2. Installation

Project Intelligence is installed globally for all coding agents on this machine:

- **Canonical Global Skill Location (Antigravity)**:
  `C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence`
- **Cross-Agent Global Junction (Codex / Claude / Shared `.agents`)**:
  `C:\Users\Isaac\.agents\skills\ProjectIntelligence` -> junction to canonical directory (ensuring a single shared `Project/` and `backups/` store across every agent).

Requirements: **Python 3.9+** (verified on Python 3.13). No `pip install` needed.

---

## 3. Directory Structure

```text
ProjectIntelligence/
├── SKILL.md                      # AI Agent operating instructions & mandatory workflows
├── README.md                     # Complete technical documentation & CLI reference
├── update-logs.md                # Change history log
├── scripts/
│   ├── registry_manager.py       # Central CLI for CRUD, search, progressive retrieval & cascades
│   ├── project_scanner.py        # Incremental SHA-256 & full filesystem/import scanner
│   ├── dependency_analyzer.py    # Direct, reverse, transitive & blast-radius analyzer
│   ├── registry_validator.py     # Read-only structural & referential integrity validator
│   └── transaction_manager.py    # Atomic multi-file commits, backups, rollbacks & logs
├── Project/
│   ├── <Project_A>/
│   │   ├── project_info.json
│   │   ├── pages.json
│   │   ├── components.json
│   │   ├── functionalities.json
│   │   ├── stylesheets.json
│   │   └── assets.json
│   └── <Project_B>/
│       └── ...
└── backups/
    ├── operations.log            # Append-only JSONL transaction log
    └── <Project_A>/              # Timestamped pre-commit snapshots (auto-pruned to latest 30)
```

---

## 4. Registering Projects

Initialize a new project registry pointing to its real source directory (and optionally run an immediate discovery scan with `--scan`):

```bash
python scripts/registry_manager.py create-project MyWebApp \
  --root-path "C:/workspace/my-web-app" \
  --name "My Web App" \
  --description "React + FastAPI customer portal" \
  --scan
```

Enrich high-level architectural decisions and conventions:

```bash
python scripts/registry_manager.py update MyWebApp project_info --data '{
  "coding_conventions": ["Functional React components", "CSS Modules for scoped styling"],
  "architectural_decisions": ["All CUD operations go through backend REST endpoints"],
  "development_instructions": {"dev": "npm run dev", "test": "npm test"}
}'
```

---

## 5. CLI Commands

### A. `registry_manager.py` (Central Interface)

```bash
# Project management
python scripts/registry_manager.py list-projects [--json]
python scripts/registry_manager.py create-project <ProjectID> --root-path <path> [--name ...] [--scan]
python scripts/registry_manager.py delete-project <ProjectID> [--dry-run] --yes

# Progressive retrieval (Levels 1..4; default is 1)
python scripts/registry_manager.py get <ProjectID> project_info --level 3
python scripts/registry_manager.py get <ProjectID> components CustomButton --level 2
python scripts/registry_manager.py batch-get <ProjectID> components CustomButton Navbar Modal --level 2
python scripts/registry_manager.py batch-get <ProjectID> all components:Navbar functionalities:useAuth --level 2

# Search & relationship lookup
python scripts/registry_manager.py search <ProjectID> components Button
python scripts/registry_manager.py search <ProjectID> all auth --field description --level 1
python scripts/registry_manager.py search <ProjectID> all --related-to HomePage
python scripts/registry_manager.py related <ProjectID> components CustomButton [--level 1]

# Record creation & updates (supports inline JSON, @file.json, --data-file, or '-' stdin)
python scripts/registry_manager.py register <ProjectID> components --data '{"id":"Badge","file_location":"src/components/Badge.tsx","description":"Status pill"}'
python scripts/registry_manager.py update <ProjectID> components Badge --description "Reusable semantic status pill"

# Explicit relationship management (auto-synchronizes reverse links)
python scripts/registry_manager.py add-rel <ProjectID> pages HomePage components_used Badge
python scripts/registry_manager.py remove-rel <ProjectID> pages HomePage components_used Badge

# Cascading rename, file move, and safe deletion
python scripts/registry_manager.py rename <ProjectID> components CustomButton PrimaryButton [--new-file src/components/PrimaryButton.tsx] [--dry-run]
python scripts/registry_manager.py move-file <ProjectID> src/styles/btn.css src/styles/primary-btn.css [--dry-run]
python scripts/registry_manager.py delete <ProjectID> components PrimaryButton --cascade --dry-run
python scripts/registry_manager.py delete <ProjectID> components PrimaryButton --cascade --yes

# Export & convenience maintenance pass-throughs
python scripts/registry_manager.py export <ProjectID> --category components --ids PrimaryButton --level 4
python scripts/registry_manager.py scan <ProjectID> [--incremental | --full | --discover] [--dry-run]
python scripts/registry_manager.py validate <ProjectID> [--json]
```

### B. `dependency_analyzer.py`

```bash
python scripts/dependency_analyzer.py direct <ProjectID> HomePage
python scripts/dependency_analyzer.py reverse <ProjectID> PrimaryButton
python scripts/dependency_analyzer.py transitive <ProjectID> PrimaryButton --direction incoming --max-depth 5
python scripts/dependency_analyzer.py page-impact <ProjectID> HomePage
python scripts/dependency_analyzer.py component-impact <ProjectID> PrimaryButton
python scripts/dependency_analyzer.py stylesheet-impact <ProjectID> button_css
python scripts/dependency_analyzer.py functionality-impact <ProjectID> useAuth
python scripts/dependency_analyzer.py asset-usage <ProjectID> logo_svg
```

### C. `project_scanner.py`

```bash
# Detect unregistered & stale files without modifying registries
python scripts/project_scanner.py <ProjectID> --discover

# Incremental SHA-256 scan (skips unchanged files; preserves AI descriptions)
python scripts/project_scanner.py <ProjectID> --incremental

# Full structural rescan with custom exclusions/extensions
python scripts/project_scanner.py <ProjectID> --full --exclude-dirs legacy tmp --extensions .tsx .ts .css
```

### D. `registry_validator.py`

```bash
python scripts/registry_validator.py <ProjectID> [--no-unregistered] [--no-imports] [--json]
```

### E. `transaction_manager.py`

```bash
python scripts/transaction_manager.py backup <ProjectID> --label before_major_refactor
python scripts/transaction_manager.py list-backups <ProjectID>
python scripts/transaction_manager.py rollback <ProjectID> [--backup-id <folder_name>]
python scripts/transaction_manager.py logs [--project <ProjectID>] [--limit 20]
```

---

## 6. Registry Schemas

All collection registries share the envelope `{"schema_version": 1, "category": "<cat>", "records": { "<id>": { ... } }}` with project-wide unique identifiers and normalized forward-slash relative file paths.

- **`project_info.json`**: `id`, `name`, `root_path`, `description`, `languages`, `frameworks`, `entry_points`, `directory_structure`, `coding_conventions`, `architectural_decisions`, `development_instructions`, `scanner_config`, `updated_at`.
- **`pages.json`**: `id`, `name`, `file_location`, `description`, `components_used`, `functionalities_used`, `stylesheets_used`, `assets_used`, `dependencies`, `external_dependencies`, `pages_depending_on_it`, `implementation_notes`.
- **`components.json`**: `id`, `name`, `file_location`, `description`, `props`, `child_components`, `dependencies`, `external_dependencies`, `components_depending_on_it`, `pages_using_it`, `functionalities_used`, `associated_stylesheets`, `css_classes`, `css_variables`, `assets_used`, `implementation_notes`.
- **`functionalities.json`**: `id`, `name`, `type`, `description`, `relevant_files`, `dependencies`, `external_dependencies`, `functionalities_depending_on_it`, `pages_using_it`, `components_using_it`, `api_endpoints`, `database_entities`, `implementation_notes`.
- **`stylesheets.json`**: `id`, `name`, `file_location`, `description`, `components_affected`, `pages_affected`, `css_selectors`, `css_variables`, `potential_overrides`, `related_stylesheets`, `styling_methodology`, `implementation_notes`.
- **`assets.json`**: `id`, `name`, `file_location`, `asset_type`, `description`, `components_using_it`, `pages_using_it`, `implementation_notes`.

*(External npm/pip packages belong in `external_dependencies` or prefixed with `ext:` inside `dependencies`, e.g., `"ext:react"`.)*

---

## 7. Cascading Operations & Operation Modes

All 10 bidirectional relationship pairs (e.g., `pages.components_used <-> components.pages_using_it`, `components.child_components <-> components.components_depending_on_it`, `components.associated_stylesheets <-> stylesheets.components_affected`, symmetric `stylesheets.related_stylesheets`, etc.) are automatically synchronized in memory on every mutation.

- `--dry-run`: Computes the full in-memory cascade, validates referential integrity, and prints the impact summary without touching disk.
- `--cascade`: Propagates file moves on `update` and resolves incoming/outgoing references on `delete`. (`rename` and `move-file` cascade automatically across all six registries.)
- `--force`: Permits explicitly authorized operations that would otherwise be blocked (such as pre-registering a not-yet-created source file as `file_status: "missing"` or deleting a depended-upon record) while preserving full transaction validation and backup safety.
- `--yes` / `--confirm` (`-y`): Explicit non-interactive confirmation flag required for destructive commands (`delete`, `delete-project`).

---

## 8. Transaction Safety

`RegistryTransaction` guarantees that multi-file updates never leave registries partially modified:

1. Loads all six JSON files once and deep-copies them into an isolated in-memory workspace.
2. Applies cascading updates and runs `registry_validator.validate_registries_in_memory()` **before** any disk write.
3. Snapshots existing JSON files to `backups/<ProjectID>/<UTC_timestamp>_<operation>/`.
4. Writes ONLY modified registries to temporary `.tmp` files inside the target directory, flushes, calls `os.fsync()`, closes handles (preventing Windows file-lock errors), and swaps via atomic `os.replace()`.
5. If any I/O or post-write verification error occurs mid-commit, automatically restores all original file bytes via atomic `os.replace()` and logs `ROLLED_BACK` to `backups/operations.log`.

---

## 9. Agent Usage Instructions

See [SKILL.md](./SKILL.md) for the complete AI agent runbook, including:
- Mandatory workflows for starting tasks, modifying/creating/renaming/deleting code, and resolving source-vs-registry drift.
- Progressive Retrieval Levels 1–4 guidelines.
- Automatic structural metadata vs. AI-maintained semantic metadata boundaries.

---

## 10. Troubleshooting

- **`ERROR: Identifier 'X' already exists in '...'`**: Identifiers are unique across all five collection registries within a project. For same-named component + stylesheet files, suffix stylesheet/asset IDs (e.g. `Button` and `Button_css`). Use `update` to modify an existing record.
- **`ERROR: Source file '...' is missing on disk`**: Verify the path is relative to `project_info.root_path` using forward slashes. If intentionally registering a planned file before creating it, pass `--force` (marks `file_status: "missing"`).
- **`STATUS: BLOCKED (record has N incoming dependent(s))` on `delete`**: Inspect dependents with `--dry-run`, update source imports first, then run `delete ... --cascade --yes`.
- **PowerShell quote escaping on `--data`**: In Windows PowerShell 5.1, pipe JSON via stdin (`'@ ... @' | python scripts/registry_manager.py register ... --data -`) or pass `--data-file payload.json`.
- **Recovering from an unintended edit**: Run `python scripts/transaction_manager.py list-backups <ProjectID>` followed by `python scripts/transaction_manager.py rollback <ProjectID>`.
