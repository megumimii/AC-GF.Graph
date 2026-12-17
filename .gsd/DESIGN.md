# DESIGN.md — Obsidian Telemetry Workbench

> Visual & interaction design specification distilled from the user's 4 reference frames and explicit brief, aligned with `anti-ui-slop` and `impeccable` (`Operate` mode).

---

## 1. Design Mode & Concept Thesis

- **Surface Mode (`impeccable`)**: **Operate** — Dense, scannable, calm developer telemetry workbench where precision, legibility, and restraint outrank decoration.
- **Concept Thesis (`anti-ui-slop`)**: *"Obsidian Telemetry Workbench"* — Deep matte charcoal/obsidian planes and `1px` structural hairlines frame an infinite dark graph canvas of **circular nodes**, reserving purple strictly as a `<8%` focal beacon (brand logo mark, active tool/selection ring, and select primary/hero cards).

---

## 2. Color Tokens (`src/styles/tokens.css`)

```css
:root {
  /* Neutral Obsidian & Charcoal Surfaces (~92%+ of UI) */
  --bg-canvas: #090a0c;
  --bg-rail: #0e1014;
  --bg-panel: #14161b;
  --bg-card: #1a1d24;
  --bg-card-hover: #222630;
  --border-subtle: #252832;
  --border-strong: #323644;

  /* Typography */
  --text-primary: #f1f3f7;
  --text-secondary: #9499a8;
  --text-muted: #636878;

  /* Restrained Purple Accent (<8% of surface area) */
  --accent-purple: #8b5cf6;
  --accent-purple-strong: #7c3aed;
  --accent-purple-dim: rgba(139, 92, 246, 0.14);
  --accent-purple-border: rgba(139, 92, 246, 0.42);

  /* Crisp Architectural Radii */
  --radius-none: 0px;
  --radius-xs: 2px;
  --radius-sm: 2px;
  --radius-md: 3px;

  /* Semantic Status Colors (Canvas hexes + WCAG-AA Solid Badge Fills, white text) */
  --status-valid: #22c55e;
  --status-stale: #f59e0b;
  --status-missing: #ef4444;
  --status-virtual: #64748b;
  --status-valid-bg: #15803d;
  --status-stale-bg: #b45309;
  --status-missing-bg: #dc2626;
  --status-virtual-bg: #475569;
  --status-text: #ffffff;

  /* Circular Graph Node Category Palette */
  --node-pages: #a78bfa;
  --node-components: #38bdf8;
  --node-functionalities: #34d399;
  --node-stylesheets: #f472b6;
  --node-assets: #94a3b8;
  --node-external: #475569;
}
```

---

## 3. Graph Node Rule (Non-Negotiable)

- **All graph nodes MUST be circular.** Never render rectangular boxes or card-shaped DOM nodes on the main graph canvas.
- Scale-ready WebGL/Canvas circular primitives (`Sigma.js` + `Graphology` in Phase 2) with clamped degree-scaled radii (`6..22`), crisp selection halo (`--accent-purple`), and muted category stroke/fill colors on `--bg-canvas` (`#090a0c`).

---

## 4. Layout Anatomy (Distilled from Reference Frames 1, 2, 4)

1. **Left Slim Icon Rail (`52px`)** — `#0e1014`, `1px solid #252832` right border:
   - Top: `AG-CF.Graph` circular purple node-cluster logo mark (`--accent-purple`).
   - Middle: View switchers (Graph, Overview Cards, Backups/Rollback, `.md`/`.txt` Import/Export).
   - Bottom: Operations Log drawer toggle & clean Shutdown power button.
2. **Top Slim Breadcrumb & Project Bar (`48px`)** — `#0e1014`, `1px solid #252832` bottom border:
   - Project selector dropdown, active lens indicator, compact `tabular-nums` node/edge/health telemetry pills, quick Scan/Validate/Backup triggers, and two-step **Shutdown App** button.
3. **Center Graph / Overview Viewport** — `#090a0c`:
   - Floating top-left `Ctrl+K` search input + compact category/layer filter pills (Ref 1).
   - Top-right layout & Focus Mode toggles.
   - Circular-node WebGL canvas (Phase 2) / matte charcoal overview cards with purple accent reserved strictly for the primary project summary card & active states (Phase 1).
4. **Right Progressive Inspector (`340px`)** — `#14161b`, `1px solid #252832` left border:
   - Node title + category badge, compact boxed relationship count badges at the top (Ref 1), followed by collapsible Level 1–4 sections (`Overview`, `Interface`, `Relationships`, `Metadata / Raw JSON`) using `tabular-nums` alignment (Ref 2 & 4).

---

## 5. Anti-UI-Slop & Impeccable Bans

- **No purple overload**: Purple (`#8b5cf6`) appears ONLY on the logo mark, active nav/selection ring, and 1 primary/hero card or primary CTA per view. Everything else stays matte black, charcoal, and dark slate gray.
- **No generic SaaS gradients**: Never apply multi-stop blue-to-purple gradients, glowing neon blurs, or glassmorphism blur soup.
- **No rectangular graph nodes**: All graph nodes remain circular across Overview, Focus, Blast Radius, and CSS Cascade views.
- **No cards-inside-cards clutter**: Use `1px` hairlines (`--border-subtle`), crisp `2px`–`3px` corners, solid contrasting status badges (no status dots), and generous dark negative space instead of heavy drop-shadows, soft rounded cards, or nested pill walls.
