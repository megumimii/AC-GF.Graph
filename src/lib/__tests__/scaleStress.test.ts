import { describe, expect, it } from 'vitest';
import { buildBlastRadiusOverlay, computeBlastRadius } from '../blastRadius';
import { analyzeCssCascade, buildCssCascadeOverlay } from '../cssCascade';
import { buildGraphologyGraph } from '../graphLayout';
import { searchGraphNodes } from '../graphQuery';
import { normalizeProjectRegistries } from '../normalizeGraph';
import { exportRegistryToMarkdown, parseImportedRegistry } from '../registryPortability';
import {
  reduceEdgeAttributes,
  reduceNodeAttributes,
  type GraphVisualState,
} from '../sigmaRenderers';
import type {
  AssetRecord,
  ComponentRecord,
  FunctionalityRecord,
  PageRecord,
  ProjectRegistryBundle,
  StylesheetRecord,
} from '../../types/registry';

const PAGE_COUNT = 200;
const COMPONENT_COUNT = 1100;
const FUNCTIONALITY_COUNT = 800;
const STYLESHEET_COUNT = 200;
const ASSET_COUNT = 200;
const TOTAL_RECORDS =
  PAGE_COUNT + COMPONENT_COUNT + FUNCTIONALITY_COUNT + STYLESHEET_COUNT + ASSET_COUNT;

function createScaleBundle(): ProjectRegistryBundle {
  const pages: Record<string, PageRecord> = {};
  for (let i = 0; i < PAGE_COUNT; i++) {
    const id = `Page_${i}`;
    pages[id] = {
      id,
      name: id,
      file_location: `src/pages/${id}.tsx`,
      description: `Synthetic page ${i} for scale verification`,
      file_status: 'valid',
      components_used: [
        `Component_${(i * 2) % 400}`,
        `Component_${(i * 2 + 1) % 400}`,
        `Component_${400 + (i % 400)}`,
        `Component_${800 + (i % 300)}`,
        `Component_${800 + ((i + 150) % 300)}`,
      ],
      functionalities_used: [
        `Func_${(i * 2) % FUNCTIONALITY_COUNT}`,
        `Func_${(i * 2 + 1) % FUNCTIONALITY_COUNT}`,
      ],
      stylesheets_used: [`Style_${i % STYLESHEET_COUNT}`],
      assets_used: [`Asset_${i % ASSET_COUNT}`],
    };
  }

  const components: Record<string, ComponentRecord> = {};
  for (let i = 0; i < COMPONENT_COUNT; i++) {
    const id = `Component_${i}`;
    let childComponents: string[] = [];
    if (i < 400) {
      childComponents = [
        `Component_${400 + (i % 400)}`,
        `Component_${400 + ((i + 100) % 400)}`,
      ];
    } else if (i < 800) {
      childComponents = [
        `Component_${800 + (i % 300)}`,
        `Component_${800 + ((i + 1) % 300)}`,
      ];
    }

    const functionalitiesUsed =
      i % 2 === 0
        ? [`Func_${i % FUNCTIONALITY_COUNT}`, `Func_${(i + 250) % FUNCTIONALITY_COUNT}`]
        : [`Func_${i % FUNCTIONALITY_COUNT}`];

    components[id] = {
      id,
      name: id,
      file_location: `src/components/${id}.tsx`,
      description: `Synthetic component ${i}`,
      file_status: 'valid',
      child_components: childComponents,
      functionalities_used: functionalitiesUsed,
      associated_stylesheets: [`Style_${i % STYLESHEET_COUNT}`],
      assets_used: i % 2 === 0 ? [`Asset_${i % ASSET_COUNT}`] : [],
      css_variables: ['--ag-space-md', `--comp-token-${i % 10}`],
      css_classes: [`ag-card-${i % 25}`, 'ag-surface'],
      props: { title: 'string', active: 'boolean' },
    };
  }

  const functionalities: Record<string, FunctionalityRecord> = {};
  for (let i = 0; i < FUNCTIONALITY_COUNT; i++) {
    const id = `Func_${i}`;
    functionalities[id] = {
      id,
      name: id,
      type: i < 100 ? 'service' : 'hook',
      description: `Synthetic functionality ${i}`,
      file_status: 'valid',
      relevant_files: [`src/services/${id}.ts`],
      dependencies: i >= 100 ? [`Func_${i % 100}`] : [],
      api_endpoints: i % 20 === 0 ? [`GET /api/v1/resource-${i}`] : [],
      database_entities: i % 20 === 0 ? [`Entity_${i}`] : [],
    };
  }

  const stylesheets: Record<string, StylesheetRecord> = {};
  for (let i = 0; i < STYLESHEET_COUNT; i++) {
    const id = `Style_${i}`;
    stylesheets[id] = {
      id,
      name: id,
      file_location: `src/styles/${id}.css`,
      description: `Synthetic stylesheet ${i}`,
      file_status: 'valid',
      styling_methodology: 'CSS Modules',
      css_variables: ['--ag-space-md', `--comp-token-${i % 10}`, `--style-var-${i}`],
      css_selectors: ['.ag-surface', `.ag-card-${i % 25}`, `.style-only-${i}`],
      potential_overrides: i % 25 === 0 ? [`.ag-override-${i}`] : [],
      related_stylesheets: i < STYLESHEET_COUNT - 1 ? [`Style_${i + 1}`] : [],
    };
  }

  const assets: Record<string, AssetRecord> = {};
  for (let i = 0; i < ASSET_COUNT; i++) {
    const id = `Asset_${i}`;
    assets[id] = {
      id,
      name: id,
      file_location: `src/assets/asset_${i}.svg`,
      asset_type: 'svg',
      file_status: 'valid',
    };
  }

  return {
    project_info: {
      schema_version: 1,
      id: 'scale-stress-2500',
      name: 'Scale Stress 2500 Benchmark',
      root_path: 'C:/projects/scale-stress-2500',
      description: 'Full-pipeline 2,500-node / 5,000+-edge stress verification bundle',
      languages: ['TypeScript', 'CSS'],
      frameworks: ['React', 'Vite'],
      entry_points: ['src/main.tsx'],
      directory_structure: {},
      coding_conventions: [],
      architectural_decisions: [],
      development_instructions: {},
      scanner_config: {},
      updated_at: '2026-12-17T00:00:00Z',
    },
    pages: { schema_version: 1, category: 'pages', records: pages },
    components: { schema_version: 1, category: 'components', records: components },
    functionalities: { schema_version: 1, category: 'functionalities', records: functionalities },
    stylesheets: { schema_version: 1, category: 'stylesheets', records: stylesheets },
    assets: { schema_version: 1, category: 'assets', records: assets },
  };
}

describe('full-pipeline scale stress benchmark (2,500 nodes / 5,000+ edges)', () => {
  it('executes normalization, layouts, diagnostics, search, reducers, and .md round-trip within interactive budgets', () => {
    const bundle = createScaleBundle();

    // 1. Normalize 2,500 canonical records and 5,000+ relationships
    const normStart = performance.now();
    const normalized = normalizeProjectRegistries(bundle);
    const normMs = performance.now() - normStart;

    expect(normMs).toBeLessThan(1500);
    expect(normalized.nodes.length).toBeGreaterThanOrEqual(TOTAL_RECORDS);
    expect(normalized.edges.length).toBeGreaterThanOrEqual(5000);
    expect(normalized.stats.brokenRefCount).toBe(0);
    expect(normalized.issues).toEqual([]);
    for (const node of normalized.nodes) {
      expect(node.radius).toBeGreaterThanOrEqual(6);
      expect(node.radius).toBeLessThanOrEqual(22);
    }

    // 2. Build tiered and radial Graphology graphs with finite, collision-free coordinates
    const tieredStart = performance.now();
    const tieredGraph = buildGraphologyGraph(normalized, 'tiered');
    const tieredMs = performance.now() - tieredStart;

    expect(tieredMs).toBeLessThan(1000);
    expect(tieredGraph.order).toBe(normalized.nodes.length);
    expect(tieredGraph.size).toBe(normalized.edges.length);

    const tieredCoords = new Set<string>();
    tieredGraph.forEachNode((_id, attrs) => {
      expect(Number.isFinite(attrs.x)).toBe(true);
      expect(Number.isFinite(attrs.y)).toBe(true);
      expect(attrs.size).toBeGreaterThanOrEqual(6);
      expect(attrs.size).toBeLessThanOrEqual(22);
      tieredCoords.add(`${attrs.x},${attrs.y}`);
    });
    expect(tieredCoords.size).toBe(normalized.nodes.length);

    const radialStart = performance.now();
    const radialGraph = buildGraphologyGraph(normalized, 'radial');
    const radialMs = performance.now() - radialStart;

    expect(radialMs).toBeLessThan(1000);
    expect(radialGraph.order).toBe(normalized.nodes.length);
    expect(radialGraph.size).toBe(normalized.edges.length);

    const radialCoords = new Set<string>();
    radialGraph.forEachNode((_id, attrs) => {
      expect(Number.isFinite(attrs.x)).toBe(true);
      expect(Number.isFinite(attrs.y)).toBe(true);
      radialCoords.add(`${attrs.x},${attrs.y}`);
    });
    expect(radialCoords.size).toBe(normalized.nodes.length);

    // 3. Blast Radius, CSS Cascade, and Node Search within interactive (< 500ms) budgets
    const blastStart = performance.now();
    const blastResult = computeBlastRadius(
      normalized.nodes,
      normalized.edges,
      'Component_500',
      { direction: 'reverse', maxHops: 'all' }
    );
    const blastMs = performance.now() - blastStart;

    expect(blastMs).toBeLessThan(500);
    expect(blastResult).not.toBeNull();
    expect(blastResult!.rootId).toBe('Component_500');
    expect(blastResult!.directNodeIds).toEqual(['Component_0', 'Component_100', 'Page_100']);
    expect(blastResult!.transitiveNodeIds).toEqual(['Page_0', 'Page_50']);
    expect(blastResult!.totalImpacted).toBe(5);

    // Also verify large transitive fan-out blast radius stays interactive
    const wideBlastStart = performance.now();
    const wideBlast = computeBlastRadius(normalized.nodes, normalized.edges, 'Func_0', {
      direction: 'reverse',
      maxHops: 'all',
    });
    const wideBlastMs = performance.now() - wideBlastStart;
    expect(wideBlastMs).toBeLessThan(500);
    expect(wideBlast).not.toBeNull();
    expect(wideBlast!.totalImpacted).toBeGreaterThan(40);

    const cssStart = performance.now();
    const cssAnalysis = analyzeCssCascade(normalized);
    const cssOverlay = buildCssCascadeOverlay(normalized, cssAnalysis, {
      kind: 'variable',
      variable: '--ag-space-md',
    });
    const cssMs = performance.now() - cssStart;

    expect(cssMs).toBeLessThan(500);
    expect(cssAnalysis.stylesheets).toHaveLength(STYLESHEET_COUNT);
    expect(cssAnalysis.variables[0]).toMatchObject({
      variable: '--ag-space-md',
      stylesheetIds: expect.arrayContaining(['Style_0', 'Style_199']),
    });
    expect(cssAnalysis.variables[0].consumerIds).toHaveLength(COMPONENT_COUNT);
    expect(
      cssAnalysis.overrides.some(
        (entry) => entry.kind === 'selector_collision' && entry.token === '.ag-surface'
      )
    ).toBe(true);
    expect(cssOverlay).not.toBeNull();
    expect(cssOverlay!.highlightedNodeIds?.size).toBe(STYLESHEET_COUNT + COMPONENT_COUNT);

    const searchStart = performance.now();
    const searchHits = searchGraphNodes(normalized.nodes, 'Component_500');
    const negativeHits = searchGraphNodes(normalized.nodes, 'nonexistent_xyz_999');
    const searchMs = performance.now() - searchStart;

    expect(searchMs).toBeLessThan(500);
    expect(searchHits.map((node) => node.id)).toEqual(['Component_500']);
    expect(negativeHits).toEqual([]);

    // 4. Sigma node & edge reducers across all 2,500 nodes and all edges under Blast Radius overlay
    const overlay = buildBlastRadiusOverlay(blastResult, normalized.edges);
    expect(overlay).not.toBeNull();

    const visualState: GraphVisualState = {
      hiddenCategories: new Set(),
      selectedNodeId: 'Component_500',
      hoveredNodeId: null,
      activeNeighbors: null,
      focusNodeIds: null,
      focusEdgeIds: null,
      lensOverlay: overlay,
    };

    const originalSampleAttrs = { ...tieredGraph.getNodeAttributes('Component_1') };

    const reducerStart = performance.now();
    const highlightedSeen: string[] = [];
    const dimmedSeen: string[] = [];

    tieredGraph.forEachNode((nodeId, attrs) => {
      const reduced = reduceNodeAttributes(nodeId, attrs, visualState);
      expect(reduced.visibility).toBe('visible');
      expect(reduced.shape).toBe('circle');
      if (overlay!.highlightedNodeIds!.has(nodeId)) {
        highlightedSeen.push(nodeId);
        expect(reduced.color).toBe(overlay!.nodeColorOverrides!.get(nodeId));
      } else {
        dimmedSeen.push(nodeId);
        expect(reduced.color).toBe('#222630');
        expect(reduced.labelVisibility).toBe('hidden');
      }
    });

    tieredGraph.forEachEdge((edgeId, attrs, source, target, sourceAttrs, targetAttrs) => {
      const reduced = reduceEdgeAttributes(
        edgeId,
        attrs,
        source,
        target,
        sourceAttrs.category,
        targetAttrs.category,
        visualState
      );
      expect(reduced.visibility).toBe('visible');
    });
    const reducerMs = performance.now() - reducerStart;

    expect(reducerMs).toBeLessThan(500);
    expect(highlightedSeen).toHaveLength(6); // root + 3 direct + 2 transitive
    expect(dimmedSeen).toHaveLength(TOTAL_RECORDS - 6);
    expect(tieredGraph.getNodeAttributes('Component_1')).toEqual(originalSampleAttrs);

    // 5. Lossless Markdown export/import round-trip
    const md = exportRegistryToMarkdown(bundle);
    const imported = parseImportedRegistry(md);

    expect(imported.mode).toBe('exact');
    expect(imported.format).toBe('md');
    expect(imported.warnings).toEqual([]);
    expect(imported.bundle.project_info.id).toBe(bundle.project_info.id);
    expect(Object.keys(imported.bundle.pages.records)).toHaveLength(PAGE_COUNT);
    expect(Object.keys(imported.bundle.components.records)).toHaveLength(COMPONENT_COUNT);
    expect(Object.keys(imported.bundle.functionalities.records)).toHaveLength(
      FUNCTIONALITY_COUNT
    );
    expect(Object.keys(imported.bundle.stylesheets.records)).toHaveLength(STYLESHEET_COUNT);
    expect(Object.keys(imported.bundle.assets.records)).toHaveLength(ASSET_COUNT);
    expect(imported.bundle.components.records.Component_500).toEqual(
      bundle.components.records.Component_500
    );
  });
});
