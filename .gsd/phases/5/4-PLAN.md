---
phase: 5
plan: 4
wave: 3
gap_closure: true
depends_on: [1, 2, 3]
files_modified:
  - src/styles/workbench.css
  - src/components/CanvasToolbar.tsx
  - .gsd/phases/5/AUDIT.md
  - update-logs.md
autonomous: true

must_haves:
  truths:
    - "All readable non-disabled UI text, labels, counters, metadata, keyboard hints, and input/textarea placeholders meet WCAG AA >= 4.5:1 contrast across dark surfaces (#090a0c, #0e1014, #14161b, #1a1d24)"
    - "Running `impeccable.cmd detect --viewport 1440x900` and `--viewport 1024x768` against the live AG-CF.Graph Vite server returns 0 primary anti-patterns (exit code 0)"
    - "npm run typecheck, npm test, npm run build, Python unittest suite, and ProjectIntelligence reconcile + registry_validator.py AG-CF.Graph (ERRORS: 0) all pass after the contrast fixes"
  artifacts:
    - "Updated src/styles/workbench.css and src/components/CanvasToolbar.tsx"
    - "Updated .gsd/phases/5/AUDIT.md and update-logs.md"
  key_links:
    - "src/styles/workbench.css sets WCAG AA >= 4.5:1 color on readable metadata/label selectors and explicit ::placeholder rules on inputs/textareas"
    - "src/components/CanvasToolbar.tsx updates KBD hint, placeholder/clear/empty/subtitle/count text to >= 4.5:1 contrast while keeping disabled states clear"
---

# Plan 5.4 (Gap Closure): Resolve Live WCAG AA Low-Contrast Violations (`impeccable detect`)

## Objective
Fix all remaining `< 4.5:1` WCAG AA contrast violations flagged by `impeccable.cmd detect` on the live rendered `AG-CF.Graph` workbench (`span.ag-select-label`, `input` placeholders, `div > kbd` `Ctrl+K` hint, category chip counters, and remaining readable `--text-muted` selectors across `src/styles/workbench.css` and `src/components/CanvasToolbar.tsx`), re-verify with live `impeccable` browser scans (`1440x900` & `1024x768`) and all test/build suites, and resynchronize `ProjectIntelligence` and `update-logs.md`.

## Context
Load these files for context:
- `.gsd/phases/5/VERIFICATION.md`
- `.gsd/phases/5/AUDIT.md`
- `.gsd/DESIGN.md`
- `C:\Users\Isaac\.gemini\config\skills\impeccable\reference\craft-floor.md`
- `src/styles/tokens.css`
- `src/styles/workbench.css`
- `src/components/CanvasToolbar.tsx`

## Tasks

<task type="auto">
  <name>Raise Readable Labels, Counters, Metadata &amp; Placeholders to WCAG AA (&gt;= 4.5:1)</name>
  <files>
    src/styles/workbench.css
    src/components/CanvasToolbar.tsx
  </files>
  <action>
    Eliminate every `< 4.5:1` contrast violation on non-disabled text and input placeholders without violating `.gsd/DESIGN.md` matte obsidian surfaces or adding purple overload.

    Steps:
    1. In `src/styles/workbench.css`:
       - Add explicit `input::placeholder, textarea::placeholder` (or `.ag-input::placeholder, .ag-textarea::placeholder, .ag-lens-search::placeholder` plus a rule scoping the CanvasToolbar search input inside `.ag-canvas-wrap input::placeholder`) with `color: var(--text-secondary); opacity: 1;` (`#9499a8` yields `6.36:1` on `--bg-panel` `#14161b` and `6.75:1` on `--bg-rail` `#0e1014`, well above `4.5:1`).
       - Replace `color: var(--text-muted)` (`#636878`, `3.04:1–3.57:1`) on all non-disabled readable labels, counters, timestamps, and metadata selectors (`.ag-select-label`, `.ag-hero-metric dt`, `.ag-meta-label`, `.ag-diag-counters`, `.ag-inspector-stat dt`, `.ag-inspector-summary::after`, `.ag-inspector-summary-count`, `.ag-inspector-key`, `.ag-inspector-group-label`, `.ag-rel-chip-kind`, `.ag-lens-panel-sub`, `.ag-lens-control-label`, `.ag-lens-metric dt`, `.ag-lens-tab-count`, `.ag-lens-meta-muted`, `.ag-drawer-timestamp`, `.ag-issue-filepath`, `.ag-ops-time`, `.ag-ops-files-summary`, `.ag-muted-inline`, `.ag-backup-row-meta`, `.ag-diff-stat dt`, `.ag-diff-entry-fields`, `.ag-reconcile-metric dt`) with `var(--text-secondary)` (`>= 5.86:1` on `#1a1d24`) or an explicit accessible muted slate token/hex that measures `>= 4.6:1` on `#1a1d24` (e.g., `#82889a` = `4.74:1` on `#1a1d24` and `5.15:1` on `#14161b`, preserving subtle hierarchy against `var(--text-secondary)` `#9499a8` and `var(--text-primary)` `#f1f3f7`).
    2. In `src/components/CanvasToolbar.tsx`:
       - Update `KBD_HINT_STYLE` (`Ctrl+K` hint on `--bg-card` `#1a1d24`), search clear `×` button, empty dropdown note (`No matching nodes in registry.`), search result subtitle (`getNodeSubtitle(node)`), and category layer count spans from `'var(--text-muted)'` to `'var(--text-secondary)'` (or `#858b9e` `>= 4.9:1` on `#1a1d24`).
       - Add a scoped class or global `.ag-canvas-wrap input::placeholder` rule so the search input placeholder `"Search nodes, files, props, tokens…"` renders at `>= 4.5:1` instead of browser default `#757575` (`3.9:1`).
       - Keep disabled control state styling distinct and intentional (`1-hop` / `2-hop` when no node is selected).

    AVOID: Modifying `.gsd/DESIGN.md` palette surfaces or breaking `src/styles/tokens.css` surface hexes.
    USE: Accessible foreground colors measuring `>= 4.5:1` against `#090a0c`, `#0e1014`, `#14161b`, and `#1a1d24`.
  </action>
  <verify>
    npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build
  </verify>
  <done>
    `workbench.css` and `CanvasToolbar.tsx` pass `typecheck` and `vite build`, and computed contrast on all readable text and placeholders is `>= 4.5:1`.
  </done>
</task>

<task type="auto">
  <name>Re-Verify Live Rendered UI with Impeccable, Run Full Suites &amp; Resync ProjectIntelligence</name>
  <files>
    .gsd/phases/5/AUDIT.md
    update-logs.md
  </files>
  <action>
    Empirically verify zero primary anti-patterns on the live rendered workbench and confirm all automated suites and ProjectIntelligence registries pass cleanly.

    Steps:
    1. Start Vite on `127.0.0.1` (ephemeral/test port) and run:
       - `& "C:\Users\Isaac\.gemini\config\skills\impeccable\scripts\impeccable.cmd" detect --json --viewport 1440x900 http://127.0.0.1:<port> --no-advisory`
       - `& "C:\Users\Isaac\.gemini\config\skills\impeccable\scripts\impeccable.cmd" detect --json --viewport 1024x768 http://127.0.0.1:<port> --no-advisory`
       Confirm exit code `0` (`0` primary anti-patterns; check secondary views `Overview`, `Backups`, and `Portability` as well). Shut down the temporary server cleanly via confirmed `POST /__pi/shutdown`.
    2. Run all verification suites sequentially:
       - `npm run typecheck`
       - `npm test`
       - `npm run build`
       - `python -m unittest discover -s "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\tests" -v`
    3. Synchronize and validate `AG-CF.Graph` in `ProjectIntelligence`:
       - `python "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py" AG-CF.Graph --reconcile --apply --prune-missing`
       - `python "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\registry_validator.py" AG-CF.Graph`
    4. Update `.gsd/phases/5/AUDIT.md` with the observed live `impeccable detect` verification results and append a concise gap-closure note to `update-logs.md`.
  </action>
  <verify>
    npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; python -m unittest discover -s "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\tests" -v; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; python "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\registry_validator.py" AG-CF.Graph
  </verify>
  <done>
    Live `impeccable.cmd detect` returns `0` primary findings across viewports, all TypeScript/Vitest/Vite/Python suites pass, `registry_validator.py AG-CF.Graph` reports `ERRORS: 0`, and `AUDIT.md` + `update-logs.md` are updated.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] Zero `[low-contrast]` or other primary anti-patterns reported by `impeccable.cmd detect` at `1440x900` and `1024x768`
- [ ] All readable non-disabled UI text, labels, counters, and placeholders meet WCAG AA `>= 4.5:1`
- [ ] `npm run typecheck`, `npm test`, `npm run build`, Python `unittest` (`12/12`), and `registry_validator.py AG-CF.Graph` (`ERRORS: 0`) all pass

## Success Criteria
- [ ] All tasks verified passing
- [ ] Failed Phase 5 Must-Have #2 confirmed passing via independent re-verification
- [ ] Zero regressions across Phases 1–5
