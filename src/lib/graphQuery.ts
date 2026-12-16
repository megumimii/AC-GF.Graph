import type {
  ComponentRecord,
  ExternalDependencyRaw,
  FunctionalityRecord,
  GraphEdge,
  GraphNode,
  StylesheetRecord,
} from '../types/registry';

export interface NeighborhoodResult {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
}

/**
 * Computes an undirected 1-hop or 2-hop neighborhood around `rootId`
 * across both incoming and outgoing graph edges.
 */
export function computeNeighborhood(
  nodes: GraphNode[],
  edges: GraphEdge[],
  rootId: string,
  maxDepth: 1 | 2
): NeighborhoodResult {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();

  if (!rootId) return { nodeIds, edgeIds };

  const validNodeIds = new Set<string>();
  for (const node of nodes) {
    validNodeIds.add(node.id);
  }

  if (!validNodeIds.has(rootId)) {
    return { nodeIds, edgeIds };
  }

  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    if (!validNodeIds.has(edge.source) || !validNodeIds.has(edge.target)) continue;
    let fromSource = adjacency.get(edge.source);
    if (!fromSource) {
      fromSource = [];
      adjacency.set(edge.source, fromSource);
    }
    fromSource.push(edge.target);

    if (edge.source !== edge.target) {
      let fromTarget = adjacency.get(edge.target);
      if (!fromTarget) {
        fromTarget = [];
        adjacency.set(edge.target, fromTarget);
      }
      fromTarget.push(edge.source);
    }
  }

  const depthByNode = new Map<string, number>([[rootId, 0]]);
  nodeIds.add(rootId);
  const queue: string[] = [rootId];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head++];
    const depth = depthByNode.get(current) ?? 0;
    if (depth >= maxDepth) continue;

    const neighbors = adjacency.get(current);
    if (!neighbors) continue;

    for (const neighbor of neighbors) {
      if (!depthByNode.has(neighbor)) {
        depthByNode.set(neighbor, depth + 1);
        nodeIds.add(neighbor);
        queue.push(neighbor);
      }
    }
  }

  for (const edge of edges) {
    if (nodeIds.has(edge.source) && nodeIds.has(edge.target)) {
      edgeIds.add(edge.id);
    }
  }

  return { nodeIds, edgeIds };
}

function valueContainsQuery(value: unknown, needle: string): boolean {
  if (typeof value === 'string') {
    return value.toLowerCase().includes(needle);
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (valueContainsQuery(item, needle)) return true;
    }
    return false;
  }
  if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if (key.toLowerCase().includes(needle)) return true;
      if (valueContainsQuery(entry, needle)) return true;
    }
  }
  return false;
}

function propsMatchQuery(props: ComponentRecord['props'], needle: string): boolean {
  if (!props) return false;
  if (Array.isArray(props)) {
    return valueContainsQuery(props, needle);
  }
  if (typeof props === 'object') {
    for (const key of Object.keys(props)) {
      if (key.toLowerCase().includes(needle)) return true;
    }
  }
  return false;
}

function scoreNodeMatch(node: GraphNode, needle: string): number {
  const idLower = node.id.toLowerCase();
  const labelLower = node.label.toLowerCase();

  if (idLower === needle) return 100;
  if (labelLower === needle) return 90;
  if (idLower.startsWith(needle)) return 70;
  if (labelLower.startsWith(needle)) return 60;
  if (idLower.includes(needle) || labelLower.includes(needle)) return 40;

  if (node.fileLocation && node.fileLocation.toLowerCase().includes(needle)) {
    return 30;
  }
  for (const file of node.relevantFiles) {
    if (file.toLowerCase().includes(needle)) return 30;
  }

  const raw = node.raw;
  if (node.category === 'external') {
    const ext = raw as ExternalDependencyRaw;
    if (ext.packageName.toLowerCase().includes(needle)) return 20;
    return 0;
  }

  if (node.category === 'components') {
    const comp = raw as ComponentRecord;
    if (
      propsMatchQuery(comp.props, needle) ||
      valueContainsQuery(comp.css_variables, needle) ||
      valueContainsQuery(comp.css_classes, needle)
    ) {
      return 20;
    }
  } else if (node.category === 'functionalities') {
    const func = raw as FunctionalityRecord;
    if (
      valueContainsQuery(func.api_endpoints, needle) ||
      valueContainsQuery(func.database_entities, needle)
    ) {
      return 20;
    }
  } else if (node.category === 'stylesheets') {
    const style = raw as StylesheetRecord;
    if (
      valueContainsQuery(style.css_variables, needle) ||
      valueContainsQuery(style.css_selectors, needle)
    ) {
      return 20;
    }
  }

  if ('description' in raw && typeof raw.description === 'string' && raw.description.toLowerCase().includes(needle)) {
    return 10;
  }

  return 0;
}

/**
 * Searches graph nodes case-insensitively across identifiers, file paths,
 * props, API endpoints, database entities, CSS tokens/selectors, and descriptions.
 */
export function searchGraphNodes(
  nodes: GraphNode[],
  query: string,
  limit = 12
): GraphNode[] {
  const needle = query.trim().toLowerCase();
  if (!needle || limit <= 0) return [];

  const matches: Array<{ node: GraphNode; score: number }> = [];

  for (const node of nodes) {
    const score = scoreNodeMatch(node, needle);
    if (score > 0) {
      matches.push({ node, score });
    }
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const degreeDiff =
      b.node.inDegree + b.node.outDegree - (a.node.inDegree + a.node.outDegree);
    if (degreeDiff !== 0) return degreeDiff;
    return a.node.id.localeCompare(b.node.id);
  });

  return matches.slice(0, limit).map((m) => m.node);
}
