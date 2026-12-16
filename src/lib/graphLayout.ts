import { MultiDirectedGraph } from 'graphology';
import type {
  EdgeKind,
  FileStatus,
  GraphNode,
  NodeCategory,
  NormalizedGraph,
} from '../types/registry';

export type LayoutMode = 'tiered' | 'radial';

export type SigmaNodeAttributes = {
  x: number;
  y: number;
  size: number;
  color: string;
  label: string;
  category: NodeCategory;
  fileStatus: FileStatus;
  degree: number;
};

export type SigmaEdgeAttributes = {
  color: string;
  size: number;
  kind: EdgeKind;
  type: 'arrow';
};

export const CATEGORY_HEX: Record<NodeCategory, string> = {
  pages: '#a78bfa',
  components: '#38bdf8',
  functionalities: '#34d399',
  stylesheets: '#f472b6',
  assets: '#94a3b8',
  external: '#475569',
};

export const DEFAULT_EDGE_COLOR = '#2e3342';

const TIER_ORDER: readonly NodeCategory[] = [
  'pages',
  'components',
  'functionalities',
  'stylesheets',
  'assets',
  'external',
];

const TIER_INDEX: Record<NodeCategory, number> = {
  pages: 0,
  components: 1,
  functionalities: 2,
  stylesheets: 3,
  assets: 4,
  external: 5,
};

const MAX_ROWS_PER_SUBCOL = 24;
const SUBCOL_SPACING_X = 120;
const TIER_GAP_X = 160;
const ROW_SPACING_Y = 72;
const RADIAL_STEP = 75;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function compareNodesByDegreeThenId(a: GraphNode, b: GraphNode): number {
  const degreeDiff = b.inDegree + b.outDegree - (a.inDegree + a.outDegree);
  if (degreeDiff !== 0) return degreeDiff;
  return a.id.localeCompare(b.id);
}

function computeTieredPositions(nodes: GraphNode[]): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return positions;

  const grouped: Record<NodeCategory, GraphNode[]> = {
    pages: [],
    components: [],
    functionalities: [],
    stylesheets: [],
    assets: [],
    external: [],
  };

  for (const node of nodes) {
    grouped[node.category].push(node);
  }

  let cursorX = 0;
  const rawPlacements: Array<{ id: string; x: number; y: number }> = [];

  for (const category of TIER_ORDER) {
    const tierNodes = grouped[category];
    if (tierNodes.length === 0) continue;

    tierNodes.sort(compareNodesByDegreeThenId);
    const subCols = Math.ceil(tierNodes.length / MAX_ROWS_PER_SUBCOL);

    for (let index = 0; index < tierNodes.length; index++) {
      const col = Math.floor(index / MAX_ROWS_PER_SUBCOL);
      const row = index % MAX_ROWS_PER_SUBCOL;
      const rowsInCol =
        col === subCols - 1
          ? tierNodes.length - col * MAX_ROWS_PER_SUBCOL
          : MAX_ROWS_PER_SUBCOL;

      const x = cursorX + col * SUBCOL_SPACING_X;
      const y = ((rowsInCol - 1) * ROW_SPACING_Y) / 2 - row * ROW_SPACING_Y;
      rawPlacements.push({ id: tierNodes[index].id, x, y });
    }

    cursorX += (subCols - 1) * SUBCOL_SPACING_X + TIER_GAP_X;
  }

  const maxX = rawPlacements.reduce((max, p) => (p.x > max ? p.x : max), 0);
  const centerX = maxX / 2;

  for (const placement of rawPlacements) {
    positions.set(placement.id, {
      x: placement.x - centerX,
      y: placement.y,
    });
  }

  return positions;
}

function computeRadialPositions(nodes: GraphNode[]): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return positions;

  const sorted = [...nodes].sort((a, b) => {
    const degreeDiff = b.inDegree + b.outDegree - (a.inDegree + a.outDegree);
    if (degreeDiff !== 0) return degreeDiff;
    const tierDiff = TIER_INDEX[a.category] - TIER_INDEX[b.category];
    if (tierDiff !== 0) return tierDiff;
    return a.id.localeCompare(b.id);
  });

  for (let index = 0; index < sorted.length; index++) {
    const radius = RADIAL_STEP * Math.sqrt(index + 1);
    const theta = index * GOLDEN_ANGLE;
    positions.set(sorted[index].id, {
      x: radius * Math.cos(theta),
      y: radius * Math.sin(theta),
    });
  }

  return positions;
}

/**
 * Computes deterministic, finite, collision-free circular-node coordinates
 * in O(N log N) time for either `tiered` or `radial` topology modes.
 */
export function computeNodePositions(
  nodes: GraphNode[],
  mode: LayoutMode
): Map<string, { x: number; y: number }> {
  return mode === 'radial' ? computeRadialPositions(nodes) : computeTieredPositions(nodes);
}

/**
 * Builds a Graphology MultiDirectedGraph ready for Sigma.js circular WebGL rendering.
 */
export function buildGraphologyGraph(
  normalized: NormalizedGraph,
  mode: LayoutMode
): MultiDirectedGraph<SigmaNodeAttributes, SigmaEdgeAttributes> {
  const graph = new MultiDirectedGraph<SigmaNodeAttributes, SigmaEdgeAttributes>();
  const positions = computeNodePositions(normalized.nodes, mode);

  for (const node of normalized.nodes) {
    if (graph.hasNode(node.id)) continue;
    const pos = positions.get(node.id) ?? { x: 0, y: 0 };
    graph.addNode(node.id, {
      x: pos.x,
      y: pos.y,
      size: node.radius,
      color: CATEGORY_HEX[node.category],
      label: node.label,
      category: node.category,
      fileStatus: node.fileStatus,
      degree: node.inDegree + node.outDegree,
    });
  }

  for (const edge of normalized.edges) {
    if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target)) continue;
    if (graph.hasEdge(edge.id)) continue;
    graph.addDirectedEdgeWithKey(edge.id, edge.source, edge.target, {
      color: DEFAULT_EDGE_COLOR,
      size: 1.2,
      kind: edge.kind,
      type: 'arrow',
    });
  }

  return graph;
}

/**
 * Updates node coordinates in place when switching layout modes without
 * rebuilding the Graphology instance or WebGL buffers from scratch.
 */
export function applyLayoutToGraph(
  graph: MultiDirectedGraph<SigmaNodeAttributes, SigmaEdgeAttributes>,
  nodes: GraphNode[],
  mode: LayoutMode
): void {
  const positions = computeNodePositions(nodes, mode);
  for (const [id, pos] of positions) {
    if (!graph.hasNode(id)) continue;
    graph.setNodeAttribute(id, 'x', pos.x);
    graph.setNodeAttribute(id, 'y', pos.y);
  }
}
