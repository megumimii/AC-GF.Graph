import type { GraphEdge, GraphNode, NodeCategory } from '../types/registry';
import type { GraphLensOverlay } from '../types/telemetry';

export type BlastDirection = 'reverse' | 'forward' | 'both';
export type BlastMaxHops = 1 | 2 | 3 | 'all';

export interface BlastRadiusOptions {
  direction: BlastDirection;
  maxHops: BlastMaxHops;
}

export interface BlastRadiusResult {
  rootId: string;
  direction: BlastDirection;
  maxHops: BlastMaxHops;
  hopByNode: ReadonlyMap<string, number>;
  directNodeIds: string[];
  transitiveNodeIds: string[];
  impactedEdgeIds: ReadonlySet<string>;
  byCategory: Record<NodeCategory, number>;
  totalImpacted: number;
  impactRatio: number;
}

const ROOT_HEX = '#8b5cf6';
const DIRECT_HOP_HEX = '#f59e0b';
const TRANSITIVE_HOP_HEX = '#b45309';
const TRANSITIVE_EDGE_HEX = '#5b4699';

const directEdgeIdsByResult = new WeakMap<BlastRadiusResult, ReadonlySet<string>>();

function emptyCategoryCounts(): Record<NodeCategory, number> {
  return {
    pages: 0,
    components: 0,
    functionalities: 0,
    stylesheets: 0,
    assets: 0,
    external: 0,
  };
}

function edgeIdTouchesRoot(edgeId: string, rootId: string): boolean {
  const symIdx = edgeId.indexOf('<->');
  if (symIdx !== -1) {
    const colonIdx = edgeId.lastIndexOf(':');
    const first = edgeId.slice(0, symIdx);
    const second = colonIdx > symIdx ? edgeId.slice(symIdx + 3, colonIdx) : edgeId.slice(symIdx + 3);
    return first === rootId || second === rootId;
  }

  const arrowIdx = edgeId.indexOf('->');
  if (arrowIdx !== -1) {
    const colonIdx = edgeId.lastIndexOf(':');
    const source = edgeId.slice(0, arrowIdx);
    const target = colonIdx > arrowIdx ? edgeId.slice(arrowIdx + 2, colonIdx) : edgeId.slice(arrowIdx + 2);
    return source === rootId || target === rootId;
  }

  return false;
}

function pushNeighbor(
  adjacency: Map<string, Array<{ neighborId: string; edge: GraphEdge }>>,
  fromId: string,
  neighborId: string,
  edge: GraphEdge
): void {
  let list = adjacency.get(fromId);
  if (!list) {
    list = [];
    adjacency.set(fromId, list);
  }
  list.push({ neighborId, edge });
}

/**
 * Computes pure directed/bidirectional BFS blast radius from `rootId` without
 * mutating input graph arrays. Remember `source -> target` means `source`
 * depends on `target` (except symmetric `related_stylesheet`).
 */
export function computeBlastRadius(
  nodes: GraphNode[],
  edges: GraphEdge[],
  rootId: string,
  options: BlastRadiusOptions
): BlastRadiusResult | null {
  if (!rootId) return null;

  const nodeById = new Map<string, GraphNode>();
  for (const node of nodes) {
    nodeById.set(node.id, node);
  }
  if (!nodeById.has(rootId)) return null;

  const adjacency = new Map<string, Array<{ neighborId: string; edge: GraphEdge }>>();
  for (const edge of edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue;

    const isSymmetric = edge.kind === 'related_stylesheet';
    const allowForward =
      options.direction === 'forward' ||
      options.direction === 'both' ||
      (options.direction === 'reverse' && isSymmetric);
    const allowReverse =
      edge.source !== edge.target &&
      (options.direction === 'reverse' ||
        options.direction === 'both' ||
        (options.direction === 'forward' && isSymmetric));

    if (allowForward) {
      pushNeighbor(adjacency, edge.source, edge.target, edge);
    }
    if (allowReverse) {
      pushNeighbor(adjacency, edge.target, edge.source, edge);
    }
  }

  const numericMaxHops =
    options.maxHops === 'all' ? Number.POSITIVE_INFINITY : options.maxHops;
  const hopByNode = new Map<string, number>([[rootId, 0]]);
  const impactedEdgeIds = new Set<string>();
  const directEdgeIds = new Set<string>();
  const queue: string[] = [rootId];
  let head = 0;

  while (head < queue.length) {
    const currentId = queue[head++];
    const currentHop = hopByNode.get(currentId) ?? 0;
    if (currentHop >= numericMaxHops) continue;

    const neighbors = adjacency.get(currentId);
    if (!neighbors) continue;

    for (const { neighborId, edge } of neighbors) {
      let neighborHop = hopByNode.get(neighborId);
      if (neighborHop === undefined) {
        neighborHop = currentHop + 1;
        hopByNode.set(neighborId, neighborHop);
        queue.push(neighborId);
      }

      if (Math.abs(currentHop - neighborHop) <= 1) {
        impactedEdgeIds.add(edge.id);
        if (edge.source === rootId || edge.target === rootId) {
          directEdgeIds.add(edge.id);
        }
      }
    }
  }

  const byCategory = emptyCategoryCounts();
  const directNodeIds: string[] = [];
  const transitiveNodeIds: string[] = [];

  for (const [nodeId, hop] of hopByNode) {
    if (hop === 0) continue;
    const node = nodeById.get(nodeId);
    if (node) byCategory[node.category] += 1;
    if (hop === 1) directNodeIds.push(nodeId);
    else transitiveNodeIds.push(nodeId);
  }

  directNodeIds.sort((a, b) => a.localeCompare(b));
  transitiveNodeIds.sort((a, b) => {
    const hopDiff = (hopByNode.get(a) ?? 0) - (hopByNode.get(b) ?? 0);
    return hopDiff !== 0 ? hopDiff : a.localeCompare(b);
  });

  const totalImpacted = directNodeIds.length + transitiveNodeIds.length;
  const impactRatio = nodeById.size > 1 ? totalImpacted / (nodeById.size - 1) : 0;

  const result: BlastRadiusResult = {
    rootId,
    direction: options.direction,
    maxHops: options.maxHops,
    hopByNode,
    directNodeIds,
    transitiveNodeIds,
    impactedEdgeIds,
    byCategory,
    totalImpacted,
    impactRatio,
  };
  directEdgeIdsByResult.set(result, directEdgeIds);
  return result;
}

/**
 * Projects a BlastRadiusResult onto a non-mutating Sigma lens overlay
 * highlighting root (#8b5cf6), direct hops (#f59e0b), and transitive hops (#b45309).
 */
export function buildBlastRadiusOverlay(
  result: BlastRadiusResult | null,
  edges?: GraphEdge[]
): GraphLensOverlay | null {
  if (!result) return null;

  const nodeColorOverrides = new Map<string, string>([[result.rootId, ROOT_HEX]]);
  const highlightedNodeIds = new Set<string>([result.rootId]);

  for (const nodeId of result.directNodeIds) {
    nodeColorOverrides.set(nodeId, DIRECT_HOP_HEX);
    highlightedNodeIds.add(nodeId);
  }
  for (const nodeId of result.transitiveNodeIds) {
    nodeColorOverrides.set(nodeId, TRANSITIVE_HOP_HEX);
    highlightedNodeIds.add(nodeId);
  }

  let directEdgeIds = directEdgeIdsByResult.get(result);
  if (!directEdgeIds && edges) {
    const fromEdges = new Set<string>();
    for (const edge of edges) {
      if (edge.source === result.rootId || edge.target === result.rootId) {
        fromEdges.add(edge.id);
      }
    }
    directEdgeIds = fromEdges;
  }

  const edgeColorOverrides = new Map<string, string>();
  for (const edgeId of result.impactedEdgeIds) {
    const touchesRoot = directEdgeIds
      ? directEdgeIds.has(edgeId)
      : edgeIdTouchesRoot(edgeId, result.rootId);
    edgeColorOverrides.set(edgeId, touchesRoot ? ROOT_HEX : TRANSITIVE_EDGE_HEX);
  }

  return {
    nodeColorOverrides,
    highlightedNodeIds,
    highlightedEdgeIds: result.impactedEdgeIds,
    edgeColorOverrides,
    dimUnmatched: true,
  };
}
