---
updated: 2026-12-17T11:12:00+08:00
---

# Project State

## Current Position

**Milestone:** v1.0 — AG-CF.Graph Companion App
**Phase:** 4 - Emergency Rollback, Agent Workflows, `.md`/`.txt` Import/Export & Python Scanner Enhancements
**Status:** Ready for execution
**Plan:** 5 plans created across 3 waves (`1-PLAN.md`–`5-PLAN.md`)

## Last Action

Completed `/plan 4`: audited `ProjectIntelligence/scripts/` against the Phase 4 Python scanner specification (identifying 6 genuine gaps without duplicating existing modules), documented `.md`/`.txt` round-trip & read-only snapshot schemas in `.gsd/phases/4/RESEARCH.md`, updated `ROADMAP.md` & `REQUIREMENTS.md` (`REQ-14`), and created 5 atomic plans across 3 waves.

## Next Steps

1. `/execute 4` — run all 5 Phase 4 plans (`4.1`, `4.2`, `4.3` in wave 1 → `4.4` in wave 2 → `4.5` in wave 3).

## Active Decisions

| Decision | Choice | Made | Affects |
|----------|--------|------|---------|
| App Name | `AG-CF.Graph` | 2026-12-17 | All phases |
| Zero-Backend Architecture | Vite + React + TypeScript localhost (`127.0.0.1`), no FastAPI; Vite plugin reads canonical JSONs & delegates mutations to `ProjectIntelligence/scripts/*.py` | 2026-12-17 | Phase 1–5 |
| Graph Renderer | Direct `sigma` v3 + `graphology` (NO `@react-sigma/core` React 19 peer conflicts); custom dark label/hover Canvas renderers; deterministic `tiered` + `radial` layouts | 2026-12-17 | Phase 2–5 |
| Graph Node Shape | Strictly **circular nodes** (`defaultNodeType: 'circle'`) | 2026-12-17 | Phase 1–5 |
| Visual Theme | Dark matte gray/black (`#090a0c`–`#1a1d24`) + restrained purple (`#8b5cf6` `<8%` accent on logo, active states, primary card) per `.gsd/DESIGN.md` | 2026-12-17 | Phase 1–5 |
| Real-Time Watch | Option 1: Continuous watch on `ProjectIntelligence/`, on-demand/debounced drift scan on target repos | 2026-12-17 | Phase 3 |
| Rollback UX | Client-side pre-rollback diff summary + confirmation modal invoking `transaction_manager.py rollback` | 2026-12-17 | Phase 4 |
| Quality & Coding Skills | `ponytail` (simple code), `anti-ui-slop` & `impeccable` (`Operate` mode) | 2026-12-17 | Phase 1–5 |
| Python Scanner Integration | Extend existing `ProjectIntelligence/scripts/` (`project_scanner.py`, `transaction_manager.py`, `dependency_analyzer.py`, `registry_validator.py`) for the 6 missing capabilities rather than creating duplicate `scanner/` + `registry/` trees | 2026-12-17 | Phase 4 (`4.1`) |
| `.md` / `.txt` Portability | Human-readable structured sections + embedded v1 JSON block (`mode: 'exact'`) with fallback deterministic section parser (`mode: 'parsed'`) opening in strictly read-only Imported Snapshot mode | 2026-12-17 | Phase 4 (`4.3`–`4.5`) |

## Blockers

None.

## Concerns

None. (`.md`/`.txt` schema and ProjectIntelligence scanner scope resolved in `.gsd/phases/4/RESEARCH.md`.)

## Session Context

Phase 1 (`8579557`, 8/8 verified), Phase 2 (`42fd595`, 9/9 verified), and Phase 3 (16/16 verified) are complete. Phase 4 is planned (`1-PLAN.md`–`5-PLAN.md` across 3 waves) and ready for `/execute 4`.
