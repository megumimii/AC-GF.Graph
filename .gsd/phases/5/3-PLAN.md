---
phase: 5
plan: 3
wave: 2
depends_on: [1, 2]
gap_closure: false
files_modified:
  - README.md
  - update-logs.md
autonomous: true

must_haves:
  truths:
    - "README.md provides clear, accurate documentation for AG-CF.Graph v1.0 (quickstart via Launch-AG-CF-Graph.bat, zero-backend 127.0.0.1 architecture, views/lenses/inspector/rollback/portability workflows, keyboard shortcuts, and ProjectIntelligence Python scanner CLI)"
    - "Full verification passes after all Phase 5 changes: npm run typecheck, npm test, npm run build, Python unittest suite (12/12), and ProjectIntelligence reconcile + validate (ERRORS: 0)"
    - "update-logs.md records the completed Phase 5 audit, refactor, scale/lifecycle verification, and v1.0 release"
  artifacts:
    - "README.md"
    - "Updated update-logs.md"
  key_links:
    - "README.md accurately documents Launch-AG-CF-Graph.bat, /__pi/* localhost bridge, and ProjectIntelligence/scripts/*.py CLI commands"
---

# Plan 5.3: Release Documentation (`README.md`), Full End-to-End Verification & Final `ProjectIntelligence` Sync

## Objective
Finalize Milestone v1.0 release documentation (`README.md`, `update-logs.md`), run the full TypeScript, Vitest, Vite production build, and Python `unittest` verification suites, and reconcile & validate the `AG-CF.Graph` registry in `ProjectIntelligence`.

## Context
- .gsd/SPEC.md
- .gsd/DESIGN.md
- .gsd/phases/5/AUDIT.md
- Launch-AG-CF-Graph.bat
- package.json
- update-logs.md

## Tasks

<task type="auto">
  <name>Author Concise v1.0 README.md</name>
  <files>
    README.md
  </files>
  <action>
    Create `README.md` at the repository root covering only verified, real features (no fluff or invented flags):
    1. Overview of **AG-CF.Graph** (*AntiGravity-ComponentFunctionalities.Graph*) — zero-backend localhost companion workbench for `ProjectIntelligence`.
    2. **Quick Start (Windows & CLI)**: double-clicking `Launch-AG-CF-Graph.bat` or running `npm install && npm run dev`, opening `http://127.0.0.1:5173`, and stopping cleanly via the in-browser **Shutdown** button.
    3. **Architecture & Security Model**: single-process Vite + React + TypeScript strictly bound to `127.0.0.1`, read-only canonical JSON bridge (`/__pi/*`), real-time `chokidar` + WebSocket sync, strict path/ID/header validation, and Python CLI delegation (`registry_validator.py`, `project_scanner.py`, `transaction_manager.py`) for maintenance/rollback actions.
    4. **Core Capabilities**: Circular-node WebGL graph (`Sigma` + `Graphology`, `2,500+` nodes), `Tiered`/`Radial` layouts, `Ctrl+K` search & `1-hop`/`2-hop` Focus Mode, diagnostic lenses (`Architecture`, `Blast Radius`, `CSS Cascade`, `Health`), Level 1–4 `NodeInspector` with `Copy Context` / `Copy batch-get` / `Open in IDE`, `TelemetryDrawer` (`Issues Queue` + `Operations Log`), Backup & Emergency Rollback Manager with client-side diff summary + Reconcile Dry-Run/Apply, and `.md`/`.txt` Registry Import/Export (Read-Only Snapshot Mode).
    5. **ProjectIntelligence Python Scanner CLI Reference**: `--incremental`, `--full`, `--reconcile --dry-run` / `--apply` / `--prune-missing`, `--require-headers`, `dependency_analyzer.py cycles`, and `dependency_analyzer.py context`.
    6. **Verification Commands**: `npm run typecheck`, `npm test`, `npm run build`, and `python -m unittest discover -s "%USERPROFILE%\.gemini\config\skills\ProjectIntelligence\tests" -v`.
  </action>
  <verify>
    Test-Path "README.md"
  </verify>
  <done>
    `README.md` exists, is concise, and matches actual repository scripts, endpoints, and CLI options.
  </done>
</task>

<task type="auto">
  <name>Run Full Release Verification Suite, Sync ProjectIntelligence &amp; Finalize update-logs.md</name>
  <files>
    update-logs.md
  </files>
  <action>
    1. Run all verification suites sequentially on PowerShell 5.1:
       - `npm run typecheck`
       - `npm test`
       - `npm run build`
       - `python -m unittest discover -s "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\tests" -v`
    2. Synchronize and validate `AG-CF.Graph` in `ProjectIntelligence`:
       - `python "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py" AG-CF.Graph --reconcile --apply --prune-missing`
       - `python "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\registry_validator.py" AG-CF.Graph`
       Confirm `VALIDATION: PASSED` and `ERRORS: 0`.
    3. Append the final Phase 5 & Milestone v1.0 release entry to `update-logs.md` with exact observed test counts and verification outcomes.
  </action>
  <verify>
    npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; python -m unittest discover -s "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\tests" -v; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; python "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\registry_validator.py" AG-CF.Graph
  </verify>
  <done>
    All TypeScript, Vitest, Vite production build, Python scanner unit tests, and `AG-CF.Graph` registry validation checks pass with 0 errors, and `update-logs.md` is updated.
  </done>
</task>

## Success Criteria
- [ ] `README.md` and `update-logs.md` are complete and accurate.
- [ ] Full release verification (`typecheck`, `test`, `build`, Python `unittest`, and `ProjectIntelligence` validation) passes with 0 errors.
