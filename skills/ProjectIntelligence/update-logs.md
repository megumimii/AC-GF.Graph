# Update Logs — Project Intelligence

## 2026-12-16 — Initial Global Release (v1.0.0)

- **Added** complete zero-dependency `ProjectIntelligence` global AI agent skill using Python Standard Library + JSON only.
- **Implemented** `scripts/transaction_manager.py` with deep-copied in-memory workspaces, `ReferenceIndex`, automatic 10-pair bidirectional synchronization, pre-commit timestamped backups, `tempfile` + `os.fsync()` + `os.replace()` atomic multi-file commits, mid-commit fault rollback, and JSONL operation logging.
- **Implemented** `scripts/registry_validator.py` for strictly read-only integrity validation (duplicate keys/IDs, missing files, invalid references, wrong target categories, outdated paths/hashes, bidirectional mismatches, unregistered files, and undeclared source imports).
- **Implemented** `scripts/dependency_analyzer.py` for direct, reverse, and cycle-safe transitive BFS lookups plus page, component, stylesheet, functionality, and asset impact analysis.
- **Implemented** `scripts/project_scanner.py` for modular multi-language/framework discovery and SHA-256 incremental rescanning while preserving AI-maintained semantic metadata (`description`, `implementation_notes`, `props` descriptions, `architectural_decisions`).
- **Implemented** `scripts/registry_manager.py` central CLI supporting project lifecycle, 4-level progressive retrieval (default Level 1), `batch-get`, compact search, relationship commands, selective export, and cascading `rename`, `move-file`, `update`, and `delete` (`--dry-run`, `--cascade`, `--force`, `--yes`).
- **Authored** `SKILL.md` and `README.md` with mandatory agent workflows and practical CLI documentation.
- **Configured** global cross-agent availability via canonical `~/.gemini/config/skills/ProjectIntelligence`, NTFS directory junction at `~/.agents/skills/ProjectIntelligence`, and global `~/.gemini/config/AGENTS.md` registration.


## 2026-12-17 — Scanner Headers, Reconciliation, CSS Cross-Check & Cycle/Context Support (v1.1.0)

- **Hardened** `scripts/transaction_manager.py` with `validate_backup_id()` path-traversal guards in `rollback_from_backup()`, `pages.css_classes` schema preservation in `normalize_record()`, and configurable `DEFAULT_SCANNER_CONFIG["type_map"]` mappings.
- **Extended** `scripts/dependency_analyzer.py` with iterative DFS cycle detection (`find_circular_dependencies()`, CLI `cycles <project>`) and compact single-record context bundling (`build_context_bundle()`, CLI `context <project> <record_id>`), supporting `--root`/`--json` before or after subcommands.
- **Extended** `scripts/registry_validator.py` with `CIRCULAR_DEPENDENCY` and `BROKEN_IMPORT` warnings (`check_cycles=True` default, disabled inside transaction commit checks).
- **Extended** `scripts/project_scanner.py` with leading `@type:`/`@description:` header parsing (`--require-headers` strict mode + AI description preservation), deterministic category registration order (`assets -> stylesheets -> functionalities -> components -> pages`), stale edge/CSS pruning on re-parsed files, cross-file CSS classname + dynamic `className={...}` uncertainty analysis, broken local import reporting, and `--reconcile` (`--dry-run`, `--apply`, `--prune-missing`) with enriched `summary` output.
- **Added** 12-case stdlib test suite in `tests/test_project_scanner.py` covering initialization, header overrides, hash caching, edge/CSS pruning, reclassification, cycles, broken imports, reconciliation, context retrieval, and fault-injected rollback recovery.
