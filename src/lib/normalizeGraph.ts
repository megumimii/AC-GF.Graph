import type {
  AssetRecord,
  CollectionCategory,
  ComponentRecord,
  EdgeKind,
  FileStatus,
  FunctionalityRecord,
  GraphEdge,
  GraphNode,
  NodeCategory,
  NormalizedGraph,
  PageRecord,
  ProjectRegistryBundle,
  RegistryDiagnostic,
  RegistryRecord,
  StylesheetRecord,
} from '../types/registry';

const COLLECTION_CATEGORIES: readonly CollectionCategory[] = [
  'pages',
  'components',
  'functionalities',
  'stylesheets',
  'assets',
];

function computeCircularRadius(inDegree: number, outDegree: number): number {
  const degree = inDegree + outDegree;
  return Math.max(6, Math.min(22, 6 + Math.round(Math.sqrt(degree) * 2.5)));
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  for (const entry of value) {
    if (typeof entry === 'string') {
      const trimmed = entry.trim();
      if (trimmed.length > 0) items.push(trimmed);
    }
  }
  return items;
}

function extractFilePaths(
  category: CollectionCategory,
  record: RegistryRecord
): { fileLocation: string | null; relevantFiles: string[] } {
  if (category === 'functionalities') {
    const relevantFiles = asStringList((record as FunctionalityRecord).relevant_files);
    return {
      fileLocation: relevantFiles[0] ?? null,
      relevantFiles,
    };
  }

  const rawLoc = (record as PageRecord | ComponentRecord | StylesheetRecord | AssetRecord).file_location;
  const fileLocation = typeof rawLoc === 'string' && rawLoc.trim().length > 0 ? rawLoc.trim() : null;
  return {
    fileLocation,
    relevantFiles: fileLocation ? [fileLocation] : [],
  };
}

function buildInternalNode(
  category: CollectionCategory,
  id: string,
  record: RegistryRecord
): GraphNode {
  const { fileLocation, relevantFiles } = extractFilePaths(category, record);
  const fileStatus: FileStatus = record.file_status ?? 'unverified';
  const label = typeof record.name === 'string' && record.name.trim().length > 0 ? record.name.trim() : id;
  const hasAiDescription =
    typeof record.description === 'string' && record.description.trim().length > 0;

  return {
    id,
    label,
    category,
    fileLocation,
    relevantFiles,
    fileStatus,
    inDegree: 0,
    outDegree: 0,
    radius: 6,
    hasAiDescription,
    raw: record,
  };
}

function normalizeExternalId(rawDep: string): { extId: string; packageName: string } | null {
  const packageName = rawDep.startsWith('ext:') ? rawDep.slice(4).trim() : rawDep.trim();
  if (packageName.length === 0) return null;
  return {
    extId: `ext:${packageName}`,
    packageName,
  };
}

/**
 * Normalizes a canonical 6-file ProjectIntelligence registry bundle into
 * deduplicated circular-ready graph nodes, directed edges, and diagnostics
 * without mutating the input bundle.
 */
export function normalizeProjectRegistries(bundle: ProjectRegistryBundle): NormalizedGraph {
  const nodesById = new Map<string, GraphNode>();
  const issues: RegistryDiagnostic[] = [];
  const edgesByKey = new Map<string, GraphEdge>();

  const categoryEntries: Array<{
    category: CollectionCategory;
    id: string;
    record: RegistryRecord;
  }> = [];

  for (const category of COLLECTION_CATEGORIES) {
    const records = bundle[category]?.records ?? {};
    for (const [key, record] of Object.entries(records)) {
      if (!record || typeof record !== 'object') continue;
      const id = typeof record.id === 'string' && record.id.trim().length > 0 ? record.id.trim() : key;
      categoryEntries.push({ category, id, record });
      if (!nodesById.has(id)) {
        const node = buildInternalNode(category, id, record);
        nodesById.set(id, node);
        if (node.fileStatus === 'missing') {
          issues.push({
            type: 'missing_file',
            recordId: id,
            category,
            message: `${category} record "${id}" references a missing file${
              node.fileLocation ? ` (${node.fileLocation})` : ''
            }`,
          });
        }
      }
    }
  }

  function ensureExternalNode(rawDep: string): string | null {
    const normalized = normalizeExternalId(rawDep);
    if (!normalized) return null;
    const { extId, packageName } = normalized;
    if (!nodesById.has(extId)) {
      nodesById.set(extId, {
        id: extId,
        label: packageName,
        category: 'external',
        fileLocation: null,
        relevantFiles: [],
        fileStatus: 'virtual',
        inDegree: 0,
        outDegree: 0,
        radius: 6,
        hasAiDescription: false,
        raw: {
          id: extId,
          name: packageName,
          packageName,
          external: true,
        },
      });
    }
    return extId;
  }

  function addDirectedEdge(
    ownerCategory: CollectionCategory,
    ownerId: string,
    sourceId: string,
    targetId: string,
    kind: EdgeKind,
    unresolvedId: string
  ): void {
    if (!nodesById.has(sourceId) || !nodesById.has(targetId)) {
      issues.push({
        type: 'broken_reference',
        recordId: ownerId,
        category: ownerCategory,
        targetId: unresolvedId,
        message: `${ownerCategory} record "${ownerId}" has unresolved ${kind} reference "${unresolvedId}"`,
      });
      return;
    }

    if (kind === 'related_stylesheet') {
      if (sourceId === targetId) return;
      const [first, second] = sourceId < targetId ? [sourceId, targetId] : [targetId, sourceId];
      const symKey = `${first}<->${second}:related_stylesheet`;
      if (!edgesByKey.has(symKey)) {
        edgesByKey.set(symKey, {
          id: symKey,
          source: first,
          target: second,
          kind,
        });
      }
      return;
    }

    const edgeKey = `${sourceId}->${targetId}:${kind}`;
    if (!edgesByKey.has(edgeKey)) {
      edgesByKey.set(edgeKey, {
        id: edgeKey,
        source: sourceId,
        target: targetId,
        kind,
      });
    }
  }

  function linkForwardRefs(
    category: CollectionCategory,
    recordId: string,
    targets: unknown,
    kind: EdgeKind
  ): void {
    for (const targetId of asStringList(targets)) {
      if (targetId.startsWith('ext:')) {
        const extId = ensureExternalNode(targetId);
        if (extId) {
          addDirectedEdge(category, recordId, recordId, extId, 'external_dep', extId);
        }
      } else {
        addDirectedEdge(category, recordId, recordId, targetId, kind, targetId);
      }
    }
  }

  function linkReverseRefs(
    category: CollectionCategory,
    recordId: string,
    sources: unknown,
    kind: EdgeKind
  ): void {
    for (const sourceId of asStringList(sources)) {
      addDirectedEdge(category, recordId, sourceId, recordId, kind, sourceId);
    }
  }

  function linkExternalDeps(
    category: CollectionCategory,
    recordId: string,
    deps: unknown
  ): void {
    for (const rawDep of asStringList(deps)) {
      const extId = ensureExternalNode(rawDep);
      if (extId) {
        addDirectedEdge(category, recordId, recordId, extId, 'external_dep', extId);
      }
    }
  }

  for (const { category, id, record } of categoryEntries) {
    switch (category) {
      case 'pages': {
        const page = record as PageRecord;
        linkForwardRefs(category, id, page.components_used, 'uses_component');
        linkForwardRefs(category, id, page.functionalities_used, 'uses_functionality');
        linkForwardRefs(category, id, page.stylesheets_used, 'uses_stylesheet');
        linkForwardRefs(category, id, page.assets_used, 'uses_asset');
        linkForwardRefs(category, id, page.dependencies, 'depends_on');
        linkExternalDeps(category, id, page.external_dependencies);
        linkReverseRefs(category, id, page.pages_depending_on_it, 'depends_on');
        break;
      }
      case 'components': {
        const comp = record as ComponentRecord;
        linkForwardRefs(category, id, comp.child_components, 'child_component');
        linkForwardRefs(category, id, comp.functionalities_used, 'uses_functionality');
        linkForwardRefs(category, id, comp.associated_stylesheets, 'uses_stylesheet');
        linkForwardRefs(category, id, comp.assets_used, 'uses_asset');
        linkForwardRefs(category, id, comp.dependencies, 'depends_on');
        linkExternalDeps(category, id, comp.external_dependencies);
        linkReverseRefs(category, id, comp.pages_using_it, 'uses_component');
        linkReverseRefs(category, id, comp.components_depending_on_it, 'child_component');
        break;
      }
      case 'functionalities': {
        const fn = record as FunctionalityRecord;
        linkForwardRefs(category, id, fn.dependencies, 'depends_on');
        linkExternalDeps(category, id, fn.external_dependencies);
        linkReverseRefs(category, id, fn.pages_using_it, 'uses_functionality');
        linkReverseRefs(category, id, fn.components_using_it, 'uses_functionality');
        linkReverseRefs(category, id, fn.functionalities_depending_on_it, 'depends_on');
        break;
      }
      case 'stylesheets': {
        const style = record as StylesheetRecord;
        linkForwardRefs(category, id, style.related_stylesheets, 'related_stylesheet');
        linkReverseRefs(category, id, style.pages_affected, 'uses_stylesheet');
        linkReverseRefs(category, id, style.components_affected, 'uses_stylesheet');
        break;
      }
      case 'assets': {
        const asset = record as AssetRecord;
        linkReverseRefs(category, id, asset.pages_using_it, 'uses_asset');
        linkReverseRefs(category, id, asset.components_using_it, 'uses_asset');
        break;
      }
    }
  }

  const edges = Array.from(edgesByKey.values());

  for (const edge of edges) {
    const sourceNode = nodesById.get(edge.source);
    const targetNode = nodesById.get(edge.target);
    if (sourceNode) sourceNode.outDegree += 1;
    if (targetNode) targetNode.inDegree += 1;
  }

  const byCategory: Record<NodeCategory, number> = {
    pages: 0,
    components: 0,
    functionalities: 0,
    stylesheets: 0,
    assets: 0,
    external: 0,
  };

  const nodes: GraphNode[] = [];
  for (const node of nodesById.values()) {
    node.radius = computeCircularRadius(node.inDegree, node.outDegree);
    byCategory[node.category] += 1;
    nodes.push(node);
  }

  let missingFileCount = 0;
  let brokenRefCount = 0;
  for (const issue of issues) {
    if (issue.type === 'missing_file') missingFileCount += 1;
    else if (issue.type === 'broken_reference') brokenRefCount += 1;
  }

  return {
    projectInfo: bundle.project_info,
    nodes,
    edges,
    issues,
    stats: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      issueCount: issues.length,
      byCategory,
      missingFileCount,
      brokenRefCount,
    },
  };
}
