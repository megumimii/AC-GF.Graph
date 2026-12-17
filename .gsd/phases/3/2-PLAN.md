---
phase: 3
plan: 2
wave: 2
depends_on:
  - 1
gap_closure: false
files_modified:
  - src/lib/blastRadius.ts
  - src/lib/__tests__/blastRadius.test.ts
  - src/lib/cssCascade.ts
  - src/lib/__tests__/cssCascade.test.ts
  - src/lib/healthOverlay.ts
  - src/lib/__tests__/healthOverlay.test.ts
autonomous: true

must_haves:
  truths:
    - "computeBlastRadius accurately traverses reverse, forward, and both edge directions (including symmetric related_stylesheet links) across depth 1, 2, 3, or all hops and produces a non-mutating GraphLensOverlay highlighting impacted circular nodes and edges while dimming unrelated items"
    - "analyzeCssCascade indexes stylesheets, CSS variables, selectors, and override conflicts using both explicit references and inferred css_variables / css_classes <-> css_selectors matches with transparent explicit vs inferred provenance"
    - "computeHealthTelemetry deduplicates issues across static diagnostics, ValidationReport, and DriftScanReport, detects client-side orphan nodes, preserves missing > stale > orphan > valid precedence, queues unregistered files, and produces semantic circular-node health colors"
  artifacts:
    - "src/lib/blastRadius.ts and src/lib/__tests__/blastRadius.test.ts"
    - "src/lib/cssCascade.ts and src/lib/__tests__/cssCascade.test.ts"
    - "src/lib/healthOverlay.ts and src/lib/__tests__/healthOverlay.test.ts"
  key_links:
    - "Each engine consumes NormalizedGraph (src/types/registry.ts) and returns GraphLensOverlay / HealthTelemetry types (src/types/telemetry.ts) cleanly without DOM or React dependencies"
---

# Plan 3.2: Pure Client-Side Diagnostic Lenses (Blast Radius, CSS Cascade & Health/Drift Overlay)

## Objective
Implement the three pure TypeScript client-side analytical engines required for Phase 3 (`blastRadius.ts`, `cssCascade.ts`, and `healthOverlay.ts`) along with comprehensive Vitest unit test suites covering normal, inferred/real-world, and negative edge cases.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/DESIGN.md
- .gsd/phases/3/RESEARCH.md
- src/types/registry.ts
- src/types/telemetry.ts
- src/lib/normalizeGraph.ts
- src/lib/graphLayout.ts
- src/lib/graphQuery.ts

## Tasks

<task type="auto">
  <name>Implement Blast Radius Traversal &amp; Overlay Builder with Unit Tests</name>
  <files>
    src/lib/blastRadius.ts
    src/lib/__tests__/blastRadius.test.ts
  </files>
  <action>
    Create the client-side Blast Radius traversal engine supporting `reverse` ("what breaks if root changes"), `forward` ("what does root depend on"), and `both` directions across `1 | 2 | 3 | 'all'` hop bounds.

    Steps:
    1. In `src/lib/blastRadius.ts`, export:
       - `BlastDirection = 'reverse' | 'forward' | 'both'`
       - `BlastMaxHops = 1 | 2 | 3 | 'all'`
       - `BlastRadiusOptions { direction: BlastDirection; maxHops: BlastMaxHops }`
       - `BlastRadiusResult { rootId: string; direction: BlastDirection; maxHops: BlastMaxHops; hopByNode: ReadonlyMap<string, number>; directNodeIds: string[]; transitiveNodeIds: string[]; impactedEdgeIds: ReadonlySet<string>; byCategory: Record<NodeCategory, number>; totalImpacted: number; impactRatio: number }`
       - `computeBlastRadius(nodes: GraphNode[], edges: GraphEdge[], rootId: string, options: BlastRadiusOptions): BlastRadiusResult | null`:
         - Return `null` if `!rootId` or `rootId` is missing from `nodes`.
         - Note edge conventions in `normalizeGraph.ts`: `source -> target` means `source` uses/depends on `target` (except `related_stylesheet`, which is symmetric between `source` and `target`). Therefore:
           - `reverse` follows incoming edges backwards (`target -> source`) plus symmetric `related_stylesheet` in both directions.
           - `forward` follows outgoing edges (`source -> target`) plus symmetric `related_stylesheet`.
           - `both` traverses both directions.
         - Perform BFS tracking minimum `hop` distance per visited node (`hop 0` = root, `hop 1` = `directNodeIds`, `hop >= 2` = `transitiveNodeIds`), stopping expansion once `hop >= numericMaxHops`.
         - Collect `impactedEdgeIds` for edges connecting two reached nodes where the edge belongs to the traversed hop step (`Math.abs(hop(u) - hop(v)) <= 1` and direction-compatible).
         - Exclude `rootId` from `totalImpacted`, compute `byCategory` over impacted nodes (`hop >= 1`), and `impactRatio = nodes.length > 1 ? totalImpacted / (nodes.length - 1) : 0`. Sort `directNodeIds` and `transitiveNodeIds` deterministically by `(hop, nodeId)`.
       - `buildBlastRadiusOverlay(result: BlastRadiusResult | null): GraphLensOverlay | null`:
         - Return `null` when `result` is `null`.
         - Assign `nodeColorOverrides`: root `#8b5cf6`, hop 1 `#f59e0b`, hop 2+ `#b45309`.
         - Populate `highlightedNodeIds` (root + all impacted nodes), `highlightedEdgeIds` (`result.impactedEdgeIds`), `edgeColorOverrides` (`#8b5cf6` when edge touches root, `#5b4699` for transitive hops), and `dimUnmatched: true`.
    2. Create `src/lib/__tests__/blastRadius.test.ts` testing:
       - Linear & diamond chains (`HomePage -> Navbar -> useAuth -> ext:jose`) under `reverse`, `forward`, and `both`.
       - Hop bounds `maxHops: 1` vs `2` vs `'all'` verifying `directNodeIds` vs `transitiveNodeIds` and `impactRatio`.
       - Cycles and symmetric `related_stylesheet` edges without infinite loops.
       - Negative cases: empty graph, unknown `rootId` returning `null`, and `buildBlastRadiusOverlay` returning `null` or setting `dimUnmatched: true` without mutating inputs.

    AVOID: Treating `reverse` as outgoing `source -> target`, because `normalizeGraph.ts` models dependencies as `consumer -> dependency` and reverse blast radius answers "who is impacted if this dependency breaks".
    USE: Pure BFS with explicit direction semantics and `Map`/`Set` lookups.
  </action>
  <verify>
    npx vitest run src/lib/__tests__/blastRadius.test.ts
  </verify>
  <done>
    All tests in `src/lib/__tests__/blastRadius.test.ts` pass via `npx vitest run`.
  </done>
</task>

<task type="auto">
  <name>Implement CSS Cascade Analyzer &amp; Overlay Builder with Unit Tests</name>
  <files>
    src/lib/cssCascade.ts
    src/lib/__tests__/cssCascade.test.ts
  </files>
  <action>
    Build the client-side CSS & Styling Cascade Lens engine powered by `stylesheets.json` and `components.json` metadata.

    Steps:
    1. In `src/lib/cssCascade.ts`, export:
       - `CssCascadeSelection = { kind: 'all' } | { kind: 'stylesheet'; stylesheetId: string } | { kind: 'variable'; variable: string } | { kind: 'selector'; selector: string } | { kind: 'override'; id: string }`
       - `CssOverrideKind = 'explicit_override' | 'selector_collision' | 'shared_variable'`
       - `CssStylesheetProfile` (`id`, `label`, `fileLocation`, `methodology`, `explicitAffectedIds: string[]`, `inferredAffectedIds: string[]`, `allAffectedIds: string[]`, `relatedStylesheetIds: string[]`, `variables: string[]`, `selectors: string[]`, `potentialOverrides: string[]`)
       - `CssVariableEntry` (`variable`, `stylesheetIds: string[]`, `consumerIds: string[]`)
       - `CssSelectorEntry` (`selector`, `stylesheetIds: string[]`, `matchedConsumerIds: string[]`)
       - `CssOverrideEntry` (`id`, `kind: CssOverrideKind`, `token: string`, `stylesheetIds: string[]`, `affectedNodeIds: string[]`, `detail: string`)
       - `CssCascadeAnalysis` (`stylesheets: CssStylesheetProfile[]`, `variables: CssVariableEntry[]`, `selectors: CssSelectorEntry[]`, `overrides: CssOverrideEntry[]`)
       - `analyzeCssCascade(graph: NormalizedGraph): CssCascadeAnalysis`:
         - Extract all nodes with `category === 'stylesheets'`.
         - Gather **explicit** affected nodes per stylesheet from `style.pages_affected`, `style.components_affected`, and incoming `uses_stylesheet` edges in `graph.edges`.
         - Gather **inferred** affected nodes by matching component `css_variables` against `style.css_variables` AND component `css_classes` against normalized class selectors from `style.css_selectors` (extracting `.className` tokens via regex `/\.([A-Za-z0-9_-]+)/g` so `.ag-btn:hover` matches `ag-btn`!). Exclude any ID already in `explicitAffectedIds` so provenance stays unambiguous.
         - Index variables (`CssVariableEntry`) and selectors (`CssSelectorEntry`) sorted by `(consumers + stylesheets desc, name asc)`.
         - Build `overrides`:
           - `'explicit_override'` for every item in `style.potential_overrides`
           - `'selector_collision'` for any non-trivial selector appearing in `>= 2` stylesheets
           - `'shared_variable'` for any CSS custom property appearing in `>= 2` stylesheets (kept distinct from collisions so shared design tokens like `tokens.css` <-> `workbench.css` are transparent without false alarms).
       - `buildCssCascadeOverlay(graph: NormalizedGraph, analysis: CssCascadeAnalysis, selection: CssCascadeSelection): GraphLensOverlay | null`:
         - Highlight active stylesheet node(s) in `#8b5cf6` (or `#f472b6` for secondary related/colliding stylesheets, `#f59e0b` for `selector_collision` / `explicit_override`), affected components/pages in their `CATEGORY_HEX` colors, highlight matching `uses_stylesheet` / `related_stylesheet` edges, and set `dimUnmatched: true` when a specific selection is active (when `selection.kind === 'all'`, highlight all stylesheets + affected consumers if any, dimming unrelated nodes when stylesheets exist).
    2. Create `src/lib/__tests__/cssCascade.test.ts` testing:
       - Explicit `components_affected` / `pages_affected` / `uses_stylesheet` edge linking.
       - Real-world global CSS case (like `AG-CF.Graph`'s `tokens.css` + `workbench.css`): `components_affected: []` yet `css_variables` + `.ag-btn:hover` selectors infer matches to components carrying `css_classes: ['ag-btn']` and `css_variables: ['--accent-purple']`.
       - Distinguishing `selector_collision` vs `shared_variable` vs `explicit_override`.
       - Negative cases: project with 0 stylesheets returns empty arrays and `buildCssCascadeOverlay` returns `null` when no stylesheets exist.

    AVOID: Treating global CSS with `components_affected: []` as affecting nothing, or conflating shared CSS variables with destructive selector collisions.
    USE: Dual explicit + inferred matching with clear provenance arrays and deterministic sorting.
  </action>
  <verify>
    npx vitest run src/lib/__tests__/cssCascade.test.ts
  </verify>
  <done>
    All tests in `src/lib/__tests__/cssCascade.test.ts` pass via `npx vitest run`.
  </done>
</task>

<task type="auto">
  <name>Implement Health/Drift Aggregator &amp; Overlay Builder with Unit Tests</name>
  <files>
    src/lib/healthOverlay.ts
    src/lib/__tests__/healthOverlay.test.ts
  </files>
  <action>
    Implement the pure client-side Health & Drift aggregator unifying static `NormalizedGraph.issues`, `ValidationReport`, `DriftScanReport`, and client-side orphan detection into circular-node health statuses and a deduplicated Issues Queue.

    Steps:
    1. In `src/lib/healthOverlay.ts`, export:
       - `HealthCounts { missing: number; stale: number; orphan: number; unregistered: number; valid: number; errors: number; warnings: number; totalQueue: number }`
       - `HealthTelemetryResult { nodeHealth: ReadonlyMap<string, NodeHealthSummary>; queue: HealthIssueItem[]; counts: HealthCounts }`
       - `computeHealthTelemetry(graph: NormalizedGraph, validation: ValidationReport | null, drift: DriftScanReport | null): HealthTelemetryResult`:
         - Build `nodeLookup = new Map(graph.nodes.map((n) => [n.id, n]))`.
         - Normalize `projectInfo.entry_points` (strip `./`, normalize forward slashes) so entry-point pages/scripts with `degree === 0` are NOT falsely flagged as orphans.
         - Collect issues with a deduplication key so identical signals across static + validator + drift don't duplicate:
           1. From `graph.issues`: `missing_file` (`severity: 'error'`, `source: 'static'`, `status: 'missing'`), `broken_reference` (`severity: 'error'`, `source: 'static'`, `status: 'missing'`).
           2. From `validation`:
              - `errors`: map `record_id` to `nodeId = nodeLookup.has(issue.record_id) ? issue.record_id : null`, `severity: 'error'`, `source: 'validator'`. Node status `'missing'`.
              - `warnings`:
                - `UNREGISTERED_FILE`: `nodeId: null`, `filePath: issue.record_id`, `severity: 'warning'`, `source: 'validator'`, increments `unregistered`.
                - `MISSING_SOURCE_FILE`: `severity: 'warning'`, maps node status `'missing'`.
                - `OUTDATED_PATH` / `MISSING_DEPENDENCY` / others: `severity: 'warning'`, maps node status `'stale'`.
           3. From `drift`:
              - `stale_records`: `[cat, id, relPath]` → `severity: 'error'`, `source: 'drift'`, maps node status `'missing'`.
              - `modified_files`: `[cat, id, relPath]` → `severity: 'warning'`, `source: 'drift'`, maps node status `'stale'`.
              - `new_files`: `[cat, id, relPath]` → `nodeId: null`, `filePath: relPath`, `code: 'UNREGISTERED_FILE'`, `severity: 'warning'`, `source: 'drift'`. Deduplicate against validator `UNREGISTERED_FILE` by `filePath`!
           4. Orphan check on internal nodes (`node.category !== 'external'`): if `node.inDegree === 0 && node.outDegree === 0` and neither `node.id` nor any `relevantFiles` matches normalized `entry_points`, and node isn't already `'missing'` or `'stale'`, emit `orphan` issue (`severity: 'warning'`, `source: 'orphan'`, `code: 'ORPHAN_NODE'`).
         - Apply strict per-node precedence: `'missing'` > `'stale'` > `'orphan'` > `'valid'` (and `'virtual'` for `category === 'external'`).
         - Sort `queue` by severity (`error` -> `warning` -> `info`), then `nodeId ?? filePath ?? ''`, then `code`.
       - `buildHealthLensOverlay(nodes: GraphNode[], nodeHealth: ReadonlyMap<string, NodeHealthSummary>): GraphLensOverlay`:
         - Map every node's circle color directly to `.gsd/DESIGN.md` semantic tokens:
           - `'missing'` -> `'#ef4444'`
           - `'stale'` -> `'#f59e0b'`
           - `'orphan'` -> `'#64748b'`
           - `'valid'` -> `'#22c55e'`
           - `'virtual'` -> `'#475569'`
         - Set `highlightedNodeIds` to problem nodes (`missing`, `stale`, `orphan`) if any exist (and `dimUnmatched: false` so healthy green nodes stay clearly visible rather than blacked out), and color edges touching `missing`/`stale` nodes subtly (`#7f1d1d` / `#78350f`).
    2. Create `src/lib/__tests__/healthOverlay.test.ts` testing:
       - Precedence: a node with both `stale` drift and `missing` validator error resolves to `'missing'`.
       - Deduplication: identical `UNREGISTERED_FILE` from validator and `new_files` from drift produces 1 queue entry, not 2; identical missing file in static `graph.issues` and `stale_records` deduplicates cleanly.
       - Orphan detection: isolated node not in `entry_points` becomes `'orphan'`, whereas isolated entry point stays `'valid'`, and `'external'` stays `'virtual'`.
       - `buildHealthLensOverlay` assigns exact `#ef4444`, `#f59e0b`, `#64748b`, `#22c55e` colors with `dimUnmatched: false`.

    AVOID: Double-counting `UNREGISTERED_FILE` / `missing_file` issues when both `ValidationReport` and `DriftScanReport` are loaded, or flagging `entry_points` as orphans.
    USE: Normalized deduplication keys (`${nodeId ?? filePath}::${kindGroup}`) and strict precedence ranking.
  </action>
  <verify>
    npx vitest run src/lib/__tests__/healthOverlay.test.ts
  </verify>
  <done>
    All tests in `src/lib/__tests__/healthOverlay.test.ts` pass via `npx vitest run`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `npx tsc --noEmit` exits 0
- [ ] `npx vitest run` passes all `blastRadius`, `cssCascade`, and `healthOverlay` test suites alongside existing tests
- [ ] None of the three pure engines mutate input `NormalizedGraph` objects or rely on DOM/browser globals

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
