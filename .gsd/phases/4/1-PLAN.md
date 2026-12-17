---
phase: 4
plan: 1
wave: 1
depends_on: []
gap_closure: false
files_modified:
  - C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\transaction_manager.py
  - C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\dependency_analyzer.py
  - C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\registry_validator.py
  - C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py
  - C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\tests\test_project_scanner.py
  - C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\SKILL.md
  - C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\update-logs.md
autonomous: true

must_haves:
  truths:
    - "transaction_manager.py validates backup_id against path traversal, preserves css_classes on pages in normalize_record, and continues atomic staging + backup/rollback cleanly"
    - "dependency_analyzer.py exposes find_circular_dependencies() (CLI: cycles <project>) and build_context_bundle() (CLI: context <project> <record_id>) returning targeted node + direct dependencies, stylesheets, relevant files, and compact edges"
    - "project_scanner.py parses @type/@description top-of-file headers with configurable type_map, reports missing_headers & malformed_headers without silently inventing headers (--require-headers supported), registers assets -> stylesheets -> functionalities -> components -> pages before edge resolution, detects broken local imports and circular dependencies, cross-checks declared vs referenced CSS classnames with dynamic className={...} uncertainty, and supports --reconcile (--dry-run / --apply / --prune-missing) pruning stale imports/classes and migrating changed classifications"
    - "All 12 end-to-end Python scanner, reconciliation, CSS, cycle, context, and fault-injected rollback scenarios pass in tests/test_project_scanner.py"
  artifacts:
    - "Extended ProjectIntelligence scripts (transaction_manager.py, dependency_analyzer.py, registry_validator.py, project_scanner.py) with zero duplicate scanner/ or registry/ directory trees"
    - "C:\\Users\\Isaac\\.gemini\\config\\skills\\ProjectIntelligence\\tests\\test_project_scanner.py"
    - "Updated SKILL.md and update-logs.md documenting new CLI flags and commands"
  key_links:
    - "project_scanner.py calls dependency_analyzer.find_circular_dependencies() and uses transaction_manager.RegistryTransaction for atomic --reconcile --apply commits"
    - "registry_validator.py surfaces broken local imports and circular dependencies alongside existing schema/bidirectional/hash checks"
---

# Plan 4.1: ProjectIntelligence Python Scanner Gaps (Headers, Reconcile, Cycles, CSS Cross-Check & Context Query)

## Objective
Close the 6 genuine gaps identified in `ProjectIntelligence/scripts/` (`@type`/`@description` header parsing, deterministic registration order, `--reconcile` dry-run/apply with stale-edge/class pruning & category migration, broken local import & circular dependency detection, cross-file CSS classname & dynamic-class uncertainty analysis, and compact `context` retrieval + enriched reports) while keeping all existing 6-file JSON schemas, AI metadata preservation, and atomic transactions intact (`ponytail` rule: extend existing scripts instead of creating a competing `scanner/` tree).

## Context
- .gsd/phases/4/RESEARCH.md
- C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\transaction_manager.py
- C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\dependency_analyzer.py
- C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\registry_validator.py
- C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py
- C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\SKILL.md

## Tasks

<task type="auto">
  <name>Harden Backups, Add Page CSS Classes, Cycle Detection &amp; Context Query</name>
  <files>
    C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\transaction_manager.py
    C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\dependency_analyzer.py
    C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\registry_validator.py
  </files>
  <action>
    Extend the three supporting ProjectIntelligence scripts cleanly using stdlib only:

    1. In `transaction_manager.py`:
       - Add `BACKUP_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")` and `validate_backup_id(backup_id: str) -> str` raising `TransactionError` on invalid/traversal IDs (including `/`, `\`, `..`). Call `validate_backup_id(backup_id)` at the start of `rollback_from_backup()` whenever `backup_id` is supplied, and verify `backup_dir.resolve().relative_to(proj_backups_dir.resolve())`.
       - In `normalize_record()` for `category == "pages"`, preserve `"css_classes": unique_list(data.get("css_classes"))` (keep default empty list cleanly so existing schemas remain compatible).
       - In `DEFAULT_SCANNER_CONFIG`, add `"type_map"` defaults mapping standardized `@type` labels (`page`, `component`, `hook`, `utility`, `context`, `service`, `middleware`, `route`, `controller`, `model`, `config`, `style`, `other`) to `(category, subtype)`.

    2. In `dependency_analyzer.py`:
       - Add `find_circular_dependencies(self) -> List[List[str]]` to `DependencyGraph` using iterative DFS over `self.outgoing` (skipping `related_stylesheets` peer links), returning deduplicated canonical cycles (normalized so smallest ID is first).
       - Add `build_context_bundle(self, record_id: str) -> Dict[str, Any]` returning `{ target, category, file, description, direct_dependencies, direct_dependents, components, functionalities, stylesheets, assets, relevant_files, edges }` — compact structural context for a single page/component/functionality without dumping unrelated project records.
       - Expose CLI subcommands `cycles <project>` and `context <project> <record_id>` (supporting existing `--root` and `--json` flags).

    3. In `registry_validator.py`:
       - Add `check_cycles: bool = True` option (defaulting cleanly without breaking `make_transaction_validator`, where `check_disk=False` or transaction validator skips expensive cycle/import warnings) and emit `WARNING` (`CIRCULAR_DEPENDENCY`) for detected cycles via `dependency_analyzer.DependencyGraph(registries).find_circular_dependencies()` and `WARNING` (`BROKEN_IMPORT`) when `check_source_imports=True` encounters a local relative/alias import (`./`, `../`, `@/`, `~/`) that resolves to no file on disk.

    AVOID: Reimplementing graph traversal in `registry_validator.py` or breaking `make_transaction_validator()` strict error semantics (cycles and broken imports are surfaced as warnings so existing transaction commits do not break unexpectedly).
  </action>
  <verify>
    python -c "import sys; sys.path.insert(0, r'C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts'); import transaction_manager as tm, dependency_analyzer as da, registry_validator as rv; tm.validate_backup_id('20261217T000000Z_manual'); print('OK')"
  </verify>
  <done>
    `validate_backup_id` rejects `../etc`, `a/b`, and empty strings; `pages` records retain `css_classes`; `dependency_analyzer.py` implements `cycles` and `context`; `registry_validator.py` reports `CIRCULAR_DEPENDENCY` and `BROKEN_IMPORT` warnings.
  </done>
</task>

<task type="auto">
  <name>Extend project_scanner.py with Headers, Deterministic Order, CSS Analysis, Broken Imports &amp; Reconcile</name>
  <files>
    C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py
  </files>
  <action>
    Extend `project_scanner.py` in place (stdlib-only) while keeping 100% backward-compatible top-level JSON keys (`project`, `mode`, `new_files`, `modified_files`, `stale_records`, `unchanged_files`, `committed`):

    1. **Header Classification (`@type:` / `@description:`)**:
       - Add `_parse_file_header(content: str) -> Dict[str, Any]` inspecting the leading comment block (`/* ... */`, consecutive `//` or `#`, or `<!-- ... -->` within first ~40 lines) for `@type:` and `@description:` tags (case-insensitive tag names).
       - Map `@type` via configurable `scanner_cfg.get("type_map")` merged with defaults (`Page`, `Component`, `Hook`, `Utility`, `Context`, `Service`, `Middleware`, `Route`, `Controller`, `Model`, `Config`, `Style`, `Other`).
       - Return explicit status (`valid`, `missing`, `malformed`) without inventing classifications:
         - Track `missing_headers: List[str]` and `malformed_headers: List[Dict[str, str]]`.
         - If header is valid, it overrides heuristic directory/name guessing and sets `functionality.type` when mapped to `functionalities`.
         - If `--require-headers` is passed and header is missing/malformed, skip registering the file and report it under `missing_headers`/`malformed_headers`. Otherwise (default mode), fall back to `_classify_file()` heuristics while still reporting `missing_headers`.
         - Populate `rec["description"]` from `@description:` ONLY if `not rec.get("description")` (never overwrite AI-authored descriptions).

    2. **Deterministic Processing Order**:
       - Order pass-1 registration & parsing strictly by category priority: `assets` → `stylesheets` → `functionalities` → `components` → `pages` (`CATEGORY_ORDER`) before pass-2 cross-file import resolution.

    3. **Broken Local Imports & Stale Edge Pruning**:
       - During pass-2, record local specifiers (`./`, `../`, `@/`, `~/`) that resolve to no file on disk into `broken_imports: List[Dict[str, str]]` (`{ file, specifier }`).
       - On modified files, `--full`, and `--reconcile`, rebuild auto-detected outgoing relationship fields (replacing prior auto-resolved edges instead of append-only concatenation) and replace auto-extracted `css_classes`, `css_selectors`, `css_variables`, `external_dependencies`, and `api_endpoints` for re-parsed files so removed imports and deleted CSS classes are pruned cleanly.
       - Preserve AI-authored `props` descriptions while adding newly discovered prop keys.

    4. **Cross-File CSS Classname & Dynamic Class Analysis**:
       - Extract `css_classes` for `pages` as well as `components`, and detect dynamic class expressions (`className={...}`, template literals, `clsx`/`cn`/`classnames` calls) setting `has_dynamic_classes = True`.
       - Cross-check all stylesheet `css_selectors` (extracting `.classname` tokens) against referenced `css_classes` across `components` and `pages` to compute:
         - `declared_classes`, `referenced_classes`, `missing_classes` (referenced in JSX/HTML but absent from tracked stylesheets), `potentially_unused_classes` (declared in stylesheets but unreferenced), and `uncertain_dynamic_files` (files using dynamic classnames, with a flag indicating unused-class results may be referenced dynamically).

    5. **Reconciliation Mode (`--reconcile` with `--dry-run` / `--apply` / `--prune-missing`)**:
       - Add `--reconcile` flag (compatible with `--dry-run` and `--apply`; default read-only preview if `--dry-run` is set, and `--apply` commits atomically via `RegistryTransaction`).
       - Compare filesystem state & file headers against existing registries to detect: unregistered files, missing/deleted files (`stale_records`), changed `@type` classifications (migrate record ID/data cleanly to the new category and update references), changed/removed imports, broken local imports, circular dependencies (via `dependency_analyzer.DependencyGraph`), duplicate IDs, and orphaned/stale relationships.
       - When `--prune-missing` is supplied with `--reconcile --apply`, delete missing-on-disk records from registries (and clean incoming references via `synchronize_bidirectional_relationships`) without touching physical source files.

    6. **Enriched Concise Report**:
       - Include `summary`, `broken_imports`, `circular_dependencies`, `missing_headers`, `malformed_headers`, `css_analysis`, `reclassification_candidates`, and `reconciliation` diff details in the returned dict and format a crisp `PROJECT SCAN COMPLETE` summary block in `format_scan_report()`.

    AVOID: Creating any new `scanner/` or `registry/` directories or storing source code bodies inside JSON registries.
  </action>
  <verify>
    python "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py" --help
  </verify>
  <done>
    `project_scanner.py` supports `--reconcile`, `--apply`, `--prune-missing`, `--require-headers`, `--dry-run`, `--full`, `--incremental`, `--discover`, and `--json`, returning all backward-compatible fields plus `summary`, `broken_imports`, `circular_dependencies`, `missing_headers`, `malformed_headers`, and `css_analysis`.
  </done>
</task>

<task type="auto">
  <name>Add Comprehensive Python Scanner &amp; Reconciler Test Suite and Update Skill Docs</name>
  <files>
    C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\tests\test_project_scanner.py
    C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\SKILL.md
    C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\update-logs.md
  </files>
  <action>
    1. Create `C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\tests\test_project_scanner.py` using Python stdlib `unittest` + `tempfile.TemporaryDirectory` with realistic fixture files (React TSX, hooks, utils, CSS with classes & variables) covering every acceptance test from the specification:
       - First-time initialization & deterministic registration order (`assets` → `stylesheets` → `functionalities` → `components` → `pages`).
       - `@type` / `@description` header parsing (valid headers override heuristics; missing/malformed headers reported accurately; AI-authored descriptions preserved; `--require-headers` strict behavior).
       - Incremental scan & unchanged-file hash caching (`unchanged_files` skips reparsing unchanged files).
       - File creation and deletion detection (`new_files`, `stale_records`).
       - Import addition & removal pruning (removed import disappears from component/page relationships after incremental/reconcile).
       - Component rename / `@type` reclassification across categories.
       - CSS classname addition, removal, missing class detection, potentially unused class detection, and dynamic `className={...}` uncertainty flagging.
       - Broken local import detection (`./missing`) & circular dependency detection (`A -> B -> A` via `dependency_analyzer.cycles`).
       - Full rescan reconstruction.
       - Dry-run reconciliation (zero disk mutation verified by file mtimes/hashes) vs Apply reconciliation (`--reconcile --apply` and `--prune-missing`).
       - Compact `context` retrieval (`dependency_analyzer.py context <project> <page>`).
       - Recovery from simulated interrupted commit (`tx._fault_after_files = 1` rolls back cleanly leaving valid JSON) and `validate_backup_id` traversal rejection (`../evil`).
    2. Update `C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\SKILL.md` briefly to document `--reconcile --dry-run/--apply`, `--require-headers`, `dependency_analyzer.py cycles`, and `dependency_analyzer.py context`.
    3. Append a concise dated entry to `C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\update-logs.md`.
  </action>
  <verify>
    python -m unittest discover -s "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\tests" -v
  </verify>
  <done>
    All tests in `test_project_scanner.py` pass with 0 failures and 0 errors, and `SKILL.md` / `update-logs.md` reflect the new capabilities.
  </done>
</task>

## Success Criteria
- [ ] All 12 Python scanner, reconciler, CSS, cycle, context, and rollback-recovery tests pass via `python -m unittest`.
- [ ] Existing `AG-CF.Graph` registry in `ProjectIntelligence/Project/AG-CF.Graph/` remains valid under `registry_validator.py AG-CF.Graph --json`.
- [ ] Zero duplicate `scanner/` or `registry/` trees created; existing 6-file schema preserved.
