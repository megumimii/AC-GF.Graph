import { describe, expect, it } from 'vitest';
import {
  CATEGORY_HEX,
  applyLayoutToGraph,
  buildGraphologyGraph,
} from '../graphLayout';
import { computeNeighborhood, searchGraphNodes } from '../graphQuery';
import type {
  EdgeKind,
  GraphEdge,
  GraphNode,
  NodeCategory,
  NormalizedGraph,
  ProjectInfo,
} from '../../types/registry';

const CATEGORIES: readonly NodeCategory[] = [
  'pages',
  'components',
  'functionalities',
  'stylesheets',
  'assets',
  'external',
];

function createStubProjectInfo(id = 'synthetic-2500'): ProjectInfo {
  return {
    schema_version: 1,
    id,
    name: 'Synthetic 2500 Benchmark',
    root_path: 'C:/projects/synthetic',
    description: 'High-scale circular-node benchmark graph',
    languages: ['TypeScript'],
    frameworks: ['React'],
    entry_points: ['src/main.tsx'],
    directory_structure: {},
    coding_conventions: [],
    architectural_decisions: [],
    development_instructions: {},
    scanner_config: {},
    updated_at: '2026-12-17T00:00:00Z',
  };
}

function createSyntheticGraph(nodeCount: number, edgeCount: number): NormalizedGraph {
  const nodes: GraphNode[] = [];
  const byCategory: Record<NodeCategory, number> = {
    pages: 0,
    components: 0,
    functionalities: 0,
    stylesheets: 0,
    assets: 0,
    external: 0,
  };

  for (let i = 0; i < nodeCount; i++) {
    const category = CATEGORIES[i % CATEGORIES.length];
    byCategory[category]++;
    const id = `${category}_node_${i}`;
    nodes.push({
      id,
      label: `Node ${i}`,
      category,
      fileLocation: category === 'external' ? null : `src/${category}/Node${i}.ts`,
      relevantFiles: category === 'external' ? [] : [`src/${category}/Node${i}.ts`],
      fileStatus: category === 'external' ? 'virtual' : 'valid',
      inDegree: 0,
      outDegree: 0,
      radius: 8,
      hasAiDescription: true,
      raw:
        category === 'external'
          ? { id, name: `pkg-${i}`, packageName: `pkg-${i}`, external: true }
          : {
              id,
              name: `Node ${i}`,
              file_location: `src/${category}/Node${i}.ts`,
              description: `Synthetic ${category} node ${i}`,
              file_status: 'valid',
            },
    });
  }

  const edges: GraphEdge[] = [];
  const edgeKinds: readonly EdgeKind[] = [
    'uses_component',
    'uses_functionality',
    'uses_stylesheet',
    'uses_asset',
    'depends_on',
  ];

  for (let i = 0; i < edgeCount; i++) {
    const sourceIdx = i % nodeCount;
    const step = 1 + Math.floor(i / nodeCount) * 7;
    const targetIdx = (sourceIdx + step) % nodeCount;
    const source = nodes[sourceIdx];
    const target = nodes[targetIdx];
    const kind = edgeKinds[i % edgeKinds.length];

    source.outDegree++;
    target.inDegree++;

    edges.push({
      id: `${source.id}->${target.id}:e${i}`,
      source: source.id,
      target: target.id,
      kind,
    });
  }

  for (const node of nodes) {
    const degree = node.inDegree + node.outDegree;
    node.radius = Math.max(6, Math.min(22, 6 + Math.round(Math.sqrt(degree) * 2.5)));
  }

  return {
    projectInfo: createStubProjectInfo(),
    nodes,
    edges,
    issues: [],
    stats: {
      nodeCount,
      edgeCount,
      issueCount: 0,
      byCategory,
      missingFileCount: 0,
      brokenRefCount: 0,
    },
  };
}

describe('graphLayout (2,500-node / 5,000-edge scale benchmark)', () => {
  it('builds tiered and radial Graphology instances under 500ms with finite, collision-free coordinates', () => {
    const synthetic = createSyntheticGraph(2500, 5000);

    const tieredStart = performance.now();
    const tieredGraph = buildGraphologyGraph(synthetic, 'tiered');
    const tieredMs = performance.now() - tieredStart;

    expect(tieredMs).toBeLessThan(500);
    expect(tieredGraph.order).toBe(2500);
    expect(tieredGraph.size).toBe(5000);

    const tieredCoords = new Set<string>();
    tieredGraph.forEachNode((_node, attrs) => {
      expect(Number.isFinite(attrs.x)).toBe(true);
      expect(Number.isFinite(attrs.y)).toBe(true);
      expect(attrs.size).toBeGreaterThanOrEqual(6);
      expect(attrs.size).toBeLessThanOrEqual(22);
      expect(attrs.color).toBe(CATEGORY_HEX[attrs.category]);
      tieredCoords.add(`${attrs.x},${attrs.y}`);
    });
    expect(tieredCoords.size).toBe(2500);

    tieredGraph.forEachEdge((_edge, attrs) => {
      expect(attrs.type).toBe('arrow');
    });

    const radialStart = performance.now();
    const radialGraph = buildGraphologyGraph(synthetic, 'radial');
    const radialMs = performance.now() - radialStart;

    expect(radialMs).toBeLessThan(500);
    expect(radialGraph.order).toBe(2500);
    expect(radialGraph.size).toBe(5000);

    const radialCoords = new Set<string>();
    radialGraph.forEachNode((_node, attrs) => {
      expect(Number.isFinite(attrs.x)).toBe(true);
      expect(Number.isFinite(attrs.y)).toBe(true);
      radialCoords.add(`${attrs.x},${attrs.y}`);
    });
    expect(radialCoords.size).toBe(2500);

    // Switching layout in place produces identical coordinates to fresh radial build
    applyLayoutToGraph(tieredGraph, synthetic.nodes, 'radial');
    expect(tieredGraph.getNodeAttributes('pages_node_0')).toEqual(
      radialGraph.getNodeAttributes('pages_node_0')
    );
  });
});

describe('computeNeighborhood', () => {
  const chainNodes: GraphNode[] = ['A', 'B', 'C', 'D'].map((id) => ({
    id,
    label: id,
    category: 'components',
    fileLocation: `src/components/${id}.tsx`,
    relevantFiles: [`src/components/${id}.tsx`],
    fileStatus: 'valid',
    inDegree: id === 'A' ? 0 : 1,
    outDegree: id === 'D' ? 0 : 1,
    radius: 8,
    hasAiDescription: false,
    raw: {
      id,
      name: id,
      file_location: `src/components/${id}.tsx`,
    },
  }));

  const chainEdges: GraphEdge[] = [
    { id: 'A->B', source: 'A', target: 'B', kind: 'child_component' },
    { id: 'B->C', source: 'B', target: 'C', kind: 'child_component' },
    { id: 'C->D', source: 'C', target: 'D', kind: 'child_component' },
  ];

  it('isolates exact 1-hop and 2-hop neighborhoods across incoming and outgoing edges', () => {
    const hop1 = computeNeighborhood(chainNodes, chainEdges, 'A', 1);
    expect(Array.from(hop1.nodeIds).sort()).toEqual(['A', 'B']);
    expect(Array.from(hop1.edgeIds).sort()).toEqual(['A->B']);
    expect(hop1.nodeIds.has('C')).toBe(false);
    expect(hop1.nodeIds.has('D')).toBe(false);

    const hop2 = computeNeighborhood(chainNodes, chainEdges, 'A', 2);
    expect(Array.from(hop2.nodeIds).sort()).toEqual(['A', 'B', 'C']);
    expect(Array.from(hop2.edgeIds).sort()).toEqual(['A->B', 'B->C']);
    expect(hop2.nodeIds.has('D')).toBe(false);

    // Undirected BFS from middle node traverses both incoming (B->C) and outgoing (C->D)
    const middleHop1 = computeNeighborhood(chainNodes, chainEdges, 'C', 1);
    expect(Array.from(middleHop1.nodeIds).sort()).toEqual(['B', 'C', 'D']);
    expect(middleHop1.nodeIds.has('A')).toBe(false);
  });

  it('returns empty sets for nonexistent or blank rootId', () => {
    const unknown = computeNeighborhood(chainNodes, chainEdges, 'DoesNotExist', 2);
    expect(unknown.nodeIds.size).toBe(0);
    expect(unknown.edgeIds.size).toBe(0);

    const blank = computeNeighborhood(chainNodes, chainEdges, '', 1);
    expect(blank.nodeIds.size).toBe(0);
    expect(blank.edgeIds.size).toBe(0);
  });
});

describe('searchGraphNodes', () => {
  const nodes: GraphNode[] = [
    {
      id: 'ordersApi',
      label: 'Orders API Client',
      category: 'functionalities',
      fileLocation: 'src/api/orders.ts',
      relevantFiles: ['src/api/orders.ts'],
      fileStatus: 'valid',
      inDegree: 3,
      outDegree: 1,
      radius: 11,
      hasAiDescription: true,
      raw: {
        id: 'ordersApi',
        name: 'Orders API Client',
        relevant_files: ['src/api/orders.ts'],
        api_endpoints: ['GET /api/orders', 'POST /api/orders'],
        database_entities: ['OrderLineItem'],
        description: 'Handles order queries and mutations',
      },
    },
    {
      id: 'tokens_css',
      label: 'Design Tokens',
      category: 'stylesheets',
      fileLocation: 'src/styles/tokens.css',
      relevantFiles: ['src/styles/tokens.css'],
      fileStatus: 'valid',
      inDegree: 5,
      outDegree: 0,
      radius: 12,
      hasAiDescription: true,
      raw: {
        id: 'tokens_css',
        name: 'Design Tokens',
        file_location: 'src/styles/tokens.css',
        css_variables: ['--bg-canvas', '--accent-purple'],
        css_selectors: ['.ag-shell', '.ag-topbar'],
      },
    },
    {
      id: 'TopBar',
      label: 'Workbench Top Bar',
      category: 'components',
      fileLocation: 'src/components/TopBar.tsx',
      relevantFiles: ['src/components/TopBar.tsx'],
      fileStatus: 'valid',
      inDegree: 1,
      outDegree: 2,
      radius: 10,
      hasAiDescription: true,
      raw: {
        id: 'TopBar',
        name: 'Workbench Top Bar',
        file_location: 'src/components/TopBar.tsx',
        props: { onConfirmShutdown: 'Two-step shutdown handler' },
      },
    },
    {
      id: 'TopBarWrapper',
      label: 'TopBar Layout Wrapper',
      category: 'components',
      fileLocation: 'src/components/TopBarWrapper.tsx',
      relevantFiles: ['src/components/TopBarWrapper.tsx'],
      fileStatus: 'valid',
      inDegree: 4,
      outDegree: 3,
      radius: 13,
      hasAiDescription: false,
      raw: {
        id: 'TopBarWrapper',
        name: 'TopBar Layout Wrapper',
        file_location: 'src/components/TopBarWrapper.tsx',
      },
    },
  ];

  it('matches across api_endpoints, css_variables, fileLocation, props, and ranks exact ID first', () => {
    expect(searchGraphNodes(nodes, '/api/orders').map((n) => n.id)).toEqual(['ordersApi']);
    expect(searchGraphNodes(nodes, '--accent-purple').map((n) => n.id)).toEqual(['tokens_css']);
    expect(searchGraphNodes(nodes, 'src/components/TopBar.tsx').map((n) => n.id)).toEqual([
      'TopBar',
    ]);
    expect(searchGraphNodes(nodes, 'onConfirmShutdown').map((n) => n.id)).toEqual(['TopBar']);
    expect(searchGraphNodes(nodes, 'OrderLineItem').map((n) => n.id)).toEqual(['ordersApi']);

    const ranked = searchGraphNodes(nodes, 'topbar');
    expect(ranked[0].id).toBe('TopBar');
    expect(ranked[1].id).toBe('TopBarWrapper');
  });

  it('returns empty array for blank, whitespace, or unmatched queries', () => {
    expect(searchGraphNodes(nodes, '')).toEqual([]);
    expect(searchGraphNodes(nodes, '   \t\n ')).toEqual([]);
    expect(searchGraphNodes(nodes, 'zzzz_no_match')).toEqual([]);
  });
});
