# DECISIONS.md — Architecture Decision Records

> **Purpose**: Log significant technical decisions and their rationale.

---

## Decisions

## [DECISION-001] Localhost Web Architecture (React + TypeScript + Python FastAPI)

**Date**: 2026-12-17
**Status**: Accepted

### Context
`AG-CF.Graph` needs to render thousands of architectural nodes smoothly in a browser, launch via a clickable Windows script, shut down cleanly from the UI, and interact safely with `ProjectIntelligence`'s Python CLI scripts.

### Decision
Use a React + TypeScript (Vite) frontend paired with a local Python (FastAPI) backend bound strictly to `127.0.0.1`. In production/launcher mode, FastAPI serves the built static frontend so a single process handles both UI and API and can be cleanly terminated from an in-browser Shutdown button.

### Rationale
- Python backend directly reuses `ProjectIntelligence/scripts/*.py` with zero logic duplication.
- Web/Canvas/WebGL graph libraries in TypeScript are best-in-class for 2,000+ node interactive graphs.
- Single-process localhost serving makes the clickable launcher and in-browser Shutdown button reliable on Windows.

### Consequences
- Requires Node.js for building the frontend and Python 3.9+ + FastAPI/uvicorn/watchdog for running the backend.

### Alternatives Considered
- Tauri desktop app (deferred: extra Rust/sidecar packaging overhead not needed for browser-first requirement).
- Pure Python UI (NiceGUI/PySide6) (rejected: weaker high-scale interactive graph canvas ergonomics).

---

## [DECISION-002] Strict Delegation to ProjectIntelligence Scripts

**Date**: 2026-12-17
**Status**: Accepted

### Context
`ProjectIntelligence` enforces Golden Rule #1: never manually edit registry JSON files directly, to preserve bidirectional reference synchronization, atomic writes, and backup history.

### Decision
All mutating or maintenance operations (incremental scan, validation, named backup, rollback) and dependency analysis queries will invoke `ProjectIntelligence/scripts/*.py` rather than reimplementing registry mutations in the companion app.

### Rationale
Guarantees 100% schema and transaction compatibility as `ProjectIntelligence` evolves.

### Consequences
Backend endpoints must safely resolve the `ProjectIntelligence` data/scripts root and handle subprocess/module outputs cleanly.

---

## [DECISION-003] Real-Time Watch Scope (Option 1)

**Date**: 2026-12-17
**Status**: Accepted

### Context
Target repositories may contain thousands of source files. Watching every source directory continuously on Windows can consume heavy OS file handles and CPU.

### Decision
Continuously watch `ProjectIntelligence/Project/` and `ProjectIntelligence/backups/operations.log` in real time (pushing updates via WebSocket/SSE), while running source-tree drift detection (`project_scanner.py --discover` / `--incremental`) on demand or via debounced manual triggers.

### Rationale
Delivers instant live visibility into AI agent registry updates with minimal system overhead even on massive multi-thousand-file repositories.

### Consequences
Source-file edits made outside an agent require clicking "Check Drift" or "Incremental Scan" to refresh hash-based stale indicators.

---

## [DECISION-004] Engineering & UI Quality Skills

**Date**: 2026-12-17
**Status**: Proposed

### Context
The user wants clean, low-bloat code and a polished, non-generic developer-tool UI.

### Decision
Adopt the `ponytail` skill for simple, maintainable implementations, and tentatively use `anti-ui-slop` and `impeccable` for UI design checks once the user provides their UI reference example.

### Rationale
Prevents over-engineered abstractions and generic AI-looking UI patterns.

### Consequences
UI phase planning (Phase 2) will incorporate the user's reference example and include explicit visual audits.

---

*Last updated: 2026-12-17*
