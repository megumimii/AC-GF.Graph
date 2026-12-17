# Phase 5 UI Craft & CSS Audit — AG-CF.Graph

> Audited against [`.gsd/DESIGN.md`](../../DESIGN.md) (*Obsidian Telemetry Workbench*), `anti-ui-slop`, `impeccable` (`Operate` mode + `craft-floor.md`), and `ProjectIntelligence`'s CSS/reconciliation analyzer.

---

## 1. Automated `project_scanner.py` Baseline

Command run:
```powershell
python "C:\Users\Isaac\.gemini\config\skills\ProjectIntelligence\scripts\project_scanner.py" AG-CF.Graph --reconcile --dry-run --json
```

Captured metrics (`mode: RECONCILE_DRY_RUN`):
- **Files:** `52` tracked on disk, `34` unchanged, `0` new, `0` modified, `0` stale.
- **Dependencies:** `0` broken imports, `0` circular dependencies.
- **Headers:** `33` files missing `@type:` / `@description:` headers, `0` malformed.
- **Reconciliation:** `reconciliation_required: true` (`changed_records`: `graphLayout`, `registry`, `telemetry`).
- **PI CSS Analyzer (`styles`):** `201` declared classes, `265` referenced classes, `75` reported missing (from stale stored `workbench_css` snapshot), `11` `potentially_unused_classes`, `2` `uncertain_dynamic_files` (`CssCascadePanel.tsx`, `NodeInspector.tsx`).

### Direct Workspace CSS Cross-Check (`src/styles/workbench.css`, 2,907 lines)
- Exact token scan across `src/**/*.{ts,tsx}` and `index.html` found **275 declared `.ag-*` classes** and **0 dead/unused classes**.
- **All 11 PI `potentially_unused_classes` are confirmed LIVE** (do **not** delete):
  - `src/App.tsx`: `ag-canvas-wrap`, `ag-inspector-dock`, `ag-shell`, `ag-stage`, `ag-stage-scroll`, `ag-stopped-card`, `ag-stopped-screen`, `ag-workbench-body`
  - `src/components/NodeInspector.tsx`: `ag-inspector-focus-btn`, `ag-inspector-focus-btn-active`, `ag-inspector-token-warn`
- **Duplicate top-level selector declarations:**
  - `.ag-dot, .ag-node-circle` (L130–136) sets `width: 7px; height: 7px;` which `.ag-node-circle` (L138–141) immediately overrides to `9px` (`ag-textarea` at L2315 & L2331 and `ag-input` at L2314 & L2324 are intentional shared-base + specialization blocks).
- **JSX class reference check:** `ag-inspector-blast-btn` (`NodeInspector.tsx` L360–361) is an intentional hook paired with `ag-inspector-focus-btn` (not missing styling).

---

## 2. Verified Passes (`DESIGN.md`, `anti-ui-slop`, `impeccable` Operate Mode)

- **Strictly circular graph nodes (`DESIGN.md §3`):** `GraphCanvas.tsx` uses `sdfCircle()` WebGL primitives, `sigmaRenderers.ts` renders circles + directional arrowheads only, and `ProjectOverview.tsx`, `NodeInspector.tsx`, `CanvasToolbar.tsx`, `BlastRadiusPanel.tsx`, and `CssCascadePanel.tsx` use `.ag-dot` / `.ag-node-circle` (`border-radius: 9999px`).
- **Purple `<8%` restraint (`DESIGN.md §5`):** Purple (`--accent-purple: #8b5cf6`) is confined to the TopBar SVG mark, active SideRail view button, empty-state primary card/CTA, active lens/toggle borders, and focus rings. Zero multi-stop SaaS gradients and zero `backdrop-filter` blur rules.
- **Solid semantic status badges (`DESIGN.md §2`):** `--status-valid-bg` (`5.02:1`), `--status-stale-bg` (`5.02:1`), `--status-missing-bg` (`4.83:1`), and `--status-virtual-bg` (`7.58:1`) with `#ffffff` text all meet WCAG AA `>= 4.5:1`.
- **Browser surfaces & `tabular-nums` (`craft-floor.md`):** `tokens.css` sets `color-scheme: dark` and `caret-color: var(--accent-purple)`; `workbench.css` themes `::selection` and `::-webkit-scrollbar*`; all numeric telemetry/counter readouts (`TopBar`, `SideRail`, `LensBar`, `ProjectOverview`, `NodeInspector`, `BlastRadiusPanel`, `CssCascadePanel`, `TelemetryDrawer`, `BackupRollbackView`, `PortabilityView`, `CanvasToolbar`) apply `.tabular-nums`.
- **Modal & keyboard Escape handling:** `BackupRollbackView.tsx` confirmation dialog (`role="dialog"`, `aria-modal="true"`) handles `Escape` and backdrop clicks (guarded by `!isRollingBack`); `CanvasToolbar.tsx` and `App.tsx` handle `Escape` cleanly.

---

## 3. Concrete Findings to Fix (Task 2 — `src/styles/workbench.css`)

### Accessibility & Keyboard Focus (`craft-floor.md` States + Contrast)
- [x] **Missing `:focus-visible` rings on interactive controls & accordions:** Add crisp `var(--accent-purple)` focus-visible styling for `.ag-inspector-summary`, `.ag-diff-cat-summary`, `.ag-ops-files-summary`, `.ag-lens-reset-btn` (also missing `:hover`), `.ag-lens-tab`, `.ag-lens-item-btn`, `.ag-lens-node-chip`, `.ag-issue-target-btn`, `.ag-backup-row`, `.ag-checkbox-label input`, and `.ag-canvas-wrap button` (inline-styled `CanvasToolbar` controls).
- [x] **Invisible keyboard focus on hidden file input (`PortabilityView.tsx`):** `.ag-file-upload-btn` wraps an `opacity: 0` `.ag-file-input`; add `.ag-file-upload-btn:focus-within` border + focus ring so keyboard Tab focus is visible.
- [x] **Inconsistent search input focus ring:** Align `.ag-lens-search:focus` (`workbench.css` L1817) with `.ag-input:focus` / `.ag-textarea:focus` (`border-color: var(--accent-purple)` + `box-shadow: 0 0 0 2px var(--accent-purple-dim)`).
- [x] **WCAG AA text contrast (`>= 4.5:1`):** Measured `--text-muted` (`#636878`) at `3.04:1–3.57:1` across dark surfaces and `--accent-purple` (`#8b5cf6`) text on `--bg-panel` at `4.27:1`. Keep `tokens.css` intact per `DESIGN.md`, and raise `.ag-lens-empty-note` / `.ag-inspector-muted` to `var(--text-secondary)` (`6.36:1` on `--bg-panel`) and `.ag-issue-target-btn:hover` text to `var(--node-pages)` (`#a78bfa`, `6.65:1` on `--bg-panel`) while keeping `--accent-purple` underline.

### Responsive Fit & Overflow Guards (`1024×768` & `1440×900`)
- [x] **Topbar vertical clipping when wrapped around `1024px`:** `.ag-topbar` (L31–41) uses fixed `height: 48px` while `.ag-topbar-controls` wraps (e.g., Snapshot mode or long project names), and `@media (max-width: 860px)` does not trigger at `1024px`. Change `.ag-topbar` to `min-height: 48px; height: auto; padding: 6px 16px;` with `.ag-topbar-brand { flex-shrink: 0; }` and tighten `.ag-topbar` / `.ag-select` inside `@media (max-width: 1120px)` so controls never clip.
- [x] **LensBar cramped horizontal scroll at `1024px` with Inspector open (`632px` stage):** `.ag-lens-bar` (L1473–1485) fixes `height: 38px; overflow-x: auto;`. Switch to `min-height: 38px; height: auto; padding: 4px 14px; flex-wrap: wrap;` (preserves `38px` single-row height at `1440px`, wraps cleanly at `1024px`).
- [x] **Floating lens panel vertical clearance when `TelemetryDrawer` is open at `1024×768`:** Tighten `@media (max-width: 1120px)` `.ag-lens-panel` to `width: min(296px, calc(100% - 28px)); max-height: calc(100% - 172px);` so it clears wrapped category chips cleanly.
- [x] **Rollback modal & form input overflow containment:** Add `max-height: calc(100vh - 40px); overflow: hidden;` on `.ag-modal` and `overflow-y: auto; min-height: 0;` on `.ag-modal-body` so tall diff lists stay scrollable inside `768px` height; change `.ag-input` from `min-width: 210px` to `min-width: 0; width: 220px; max-width: 100%;`.

### CSS Deduplication
- [x] **Eliminate redundant `.ag-dot` / `.ag-node-circle` `width`/`height` override (`workbench.css` L130–141):** Share only `border-radius: 9999px; flex-shrink: 0;` and define `.ag-dot` (`7px`) and `.ag-node-circle` (`9px`) separately without duplicate selector overrides.

---

## 4. Deferred Out-of-Scope Observations (Not Modified in Plan 5.1)
- `src/components/GraphCanvas.tsx` (L439, L466): fallback/empty overlay boxes use inline `borderRadius: '10px'` / `'8px'` instead of `--radius-md` (`3px`).
- `src/components/CanvasToolbar.tsx`: uses inline `CSSProperties` objects rather than `workbench.css` classes (focus-visible is handled via `.ag-canvas-wrap button:focus-visible` in `workbench.css`).
- `ProjectIntelligence` header/hash reconciliation (`33` missing `@type:`/`@description:` headers and `3` `changed_records`) — handled in Plan 5.3.

---

## 5. Plan 5.4 Gap-Closure Live `impeccable detect` Verification (`2026-12-17`)
- **WCAG AA Contrast Fixes (`src/styles/workbench.css`, `src/components/CanvasToolbar.tsx`)**:
  - Added global `input::placeholder, textarea::placeholder { color: var(--text-secondary); opacity: 1; }` (`#9499a8`, `5.93:1`–`6.36:1` across `#14161b`/`#1a1d24`) replacing browser-default `#757575` (`3.9:1`) placeholders in `CanvasToolbar`, `CssCascadePanel`, `BackupRollbackView`, and `PortabilityView`.
  - Replaced all 24 non-disabled readable `var(--text-muted)` (`#636878`, `3.04:1–3.57:1`) selectors in `src/styles/workbench.css` with `var(--text-secondary)` (`.ag-select-label`) or `#8a90a2` (`4.75:1`–`6.22:1` across `#090a0c`–`#222630`, `>= 4.54:1` on `--accent-purple-dim`).
  - Updated `CanvasToolbar.tsx` `KBD_HINT_STYLE`, search icon, clear `×` button, empty dropdown note, search result subtitle, and layer chips/counts to `var(--text-secondary)` / `#8a90a2` (with line-through hidden-layer treatment instead of contrast-degrading `opacity: 0.5`) while keeping disabled `1-hop`/`2-hop` controls distinct.
  - Deviation Rule 1 fix: raised sub-`11px` functional text (`10px`/`10.5px`) in `NodeInspector`, `LensBar`, `BackupRollbackView`, and `CanvasToolbar` (`ag-inspector-stat dt`, `ag-inspector-group-label`, `ag-rel-chip-kind`, `ag-lens-metric dt`, `ag-lens-pivot-btn`, `ag-lens-tab-count`, `ag-diff-stat dt`, `ag-reconcile-metric dt`, `ag-status-badge-mono`, `ag-diag-status`, `ag-kbd-inline`, `ag-topbar-snapshot-exit`, `KBD_HINT_STYLE`, category tag) to `11px` to satisfy `craft-floor.md` & `impeccable` `undersized-ui-text` checks.
- **Live `impeccable.cmd detect` Results (`http://127.0.0.1:5193`, `--no-advisory`)**:
  - `impeccable.cmd detect --json --viewport 1440x900 http://127.0.0.1:5193 --no-advisory` → **exit 0** (`[]`, `0` primary anti-patterns)
  - `impeccable.cmd detect --json --viewport 1024x768 http://127.0.0.1:5193 --no-advisory` → **exit 0** (`[]`, `0` primary anti-patterns)
  - Multi-view CDP scans (`impeccable.cmd detect --cdp 9229 --json --no-advisory`) across `Graph`, `Graph + NodeInspector + TelemetryDrawer`, `Blast Radius` lens, `CSS Cascade` lens, `Overview`, `Backups`, `Portability`, and `Graph 1024×768` → **all 8 views exited `0` with `[]` (`0` primary findings)**.
- **Suites & Registry Sync**:
  - `npm run typecheck` (`0`), `npm test` (`17/17` files, `83/83` tests), `npm run build` (`63` modules), `python -m unittest` (`12/12`), `project_scanner.py AG-CF.Graph --reconcile --apply --prune-missing` (`MODIFIED_SYNCED: 2`, `VALIDATION: PASSED`), `registry_validator.py AG-CF.Graph` (`ERRORS: 0`).
