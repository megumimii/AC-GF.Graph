import type {
  AssetRecord,
  ComponentRecord,
  EdgeKind,
  ExternalDependencyRaw,
  FileStatus,
  FunctionalityRecord,
  GraphNode,
  NodeCategory,
  NormalizedGraph,
  RegistryDiagnostic,
  StylesheetRecord,
} from '../types/registry';

export interface InspectorRelation {
  nodeId: string;
  label: string;
  category: NodeCategory;
  kind: EdgeKind;
}

export interface InspectorPropEntry {
  key: string;
  value: string;
}

export interface InspectorLevel1 {
  id: string;
  label: string;
  category: NodeCategory;
  fileLocation: string | null;
  relevantFiles: string[];
  description: string;
  fileStatus: FileStatus;
  autoDiscovered: boolean;
}

export interface InspectorLevel2 {
  props: InspectorPropEntry[];
  apiEndpoints: string[];
  databaseEntities: string[];
  functionalityType: string | null;
  cssSelectors: string[];
  cssVariables: string[];
  cssClasses: string[];
  stylingMethodology: string | null;
  potentialOverrides: string[];
  assetType: string | null;
  packageName: string | null;
  hasAny: boolean;
}

export interface InspectorLevel3 {
  incoming: InspectorRelation[];
  outgoing: InspectorRelation[];
  issues: RegistryDiagnostic[];
}

export interface InspectorLevel4 {
  implementationNotes: string;
  fileHash: string | null;
  fileHashes: Record<string, string>;
  rawJson: string;
}

export interface NodeInspectorProjection {
  level1: InspectorLevel1;
  level2: InspectorLevel2;
  level3: InspectorLevel3;
  level4: InspectorLevel4;
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function formatScalarOrJson(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  for (const entry of value) {
    const str = asNonEmptyString(entry);
    if (str !== null) items.push(str);
  }
  return items;
}

function formatUnknownList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  for (const entry of value) {
    if (typeof entry === 'string') {
      const trimmed = entry.trim();
      if (trimmed) items.push(trimmed);
      continue;
    }
    if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      const method = asNonEmptyString(record.method);
      const path = asNonEmptyString(record.path ?? record.endpoint ?? record.url);
      if (method && path) {
        items.push(`${method.toUpperCase()} ${path}`);
        continue;
      }
      const formatted = formatScalarOrJson(entry);
      if (formatted) items.push(formatted);
    } else {
      const formatted = formatScalarOrJson(entry);
      if (formatted) items.push(formatted);
    }
  }
  return items;
}

function normalizeProps(rawProps: ComponentRecord['props']): InspectorPropEntry[] {
  if (!rawProps) return [];

  if (Array.isArray(rawProps)) {
    const entries: InspectorPropEntry[] = [];
    rawProps.forEach((item, index) => {
      if (typeof item === 'string') {
        const key = item.trim();
        if (key) entries.push({ key, value: '' });
      } else if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>;
        const key = asNonEmptyString(record.name ?? record.key) ?? `prop_${index}`;
        const rest = record.type ?? record.value ?? record.default ?? item;
        entries.push({ key, value: formatScalarOrJson(rest) });
      }
    });
    return entries;
  }

  if (typeof rawProps === 'object') {
    return Object.entries(rawProps).map(([key, value]) => ({
      key,
      value: formatScalarOrJson(value),
    }));
  }

  return [];
}

function normalizeFileHashes(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, hash] of Object.entries(value as Record<string, unknown>)) {
    const str = asNonEmptyString(hash);
    if (str !== null) {
      result[key] = str;
    }
  }
  return result;
}

function compareRelations(a: InspectorRelation, b: InspectorRelation): number {
  const labelDiff = a.label.localeCompare(b.label);
  if (labelDiff !== 0) return labelDiff;
  const idDiff = a.nodeId.localeCompare(b.nodeId);
  if (idDiff !== 0) return idDiff;
  return a.kind.localeCompare(b.kind);
}

function safeRawJson(raw: GraphNode['raw']): string {
  try {
    return JSON.stringify(raw, null, 2) ?? '{}';
  } catch {
    return '{}';
  }
}

/**
 * Projects a normalized graph node and full graph context into deterministic
 * ProjectIntelligence Levels 1-4 inspector view models.
 */
export function projectNodeInspector(
  node: GraphNode,
  graph: NormalizedGraph
): NodeInspectorProjection {
  const raw = node.raw;

  const level1: InspectorLevel1 = {
    id: node.id,
    label: node.label,
    category: node.category,
    fileLocation: node.fileLocation,
    relevantFiles: [...node.relevantFiles],
    description: 'description' in raw ? (asNonEmptyString(raw.description) ?? '') : '',
    fileStatus: node.fileStatus,
    autoDiscovered: 'auto_discovered' in raw && Boolean(raw.auto_discovered),
  };

  let props: InspectorPropEntry[] = [];
  let apiEndpoints: string[] = [];
  let databaseEntities: string[] = [];
  let functionalityType: string | null = null;
  let cssSelectors: string[] = [];
  let cssVariables: string[] = [];
  let cssClasses: string[] = [];
  let stylingMethodology: string | null = null;
  let potentialOverrides: string[] = [];
  let assetType: string | null = null;
  let packageName: string | null = null;

  if (node.category === 'components') {
    const comp = raw as ComponentRecord;
    props = normalizeProps(comp.props);
    cssClasses = asStringList(comp.css_classes);
    cssVariables = asStringList(comp.css_variables);
  } else if (node.category === 'functionalities') {
    const fn = raw as FunctionalityRecord;
    functionalityType = asNonEmptyString(fn.type);
    apiEndpoints = formatUnknownList(fn.api_endpoints);
    databaseEntities = asStringList(fn.database_entities);
  } else if (node.category === 'stylesheets') {
    const style = raw as StylesheetRecord;
    cssSelectors = asStringList(style.css_selectors);
    cssVariables = asStringList(style.css_variables);
    potentialOverrides = formatUnknownList(style.potential_overrides);
    stylingMethodology = asNonEmptyString(style.styling_methodology);
  } else if (node.category === 'assets') {
    const asset = raw as AssetRecord;
    assetType = asNonEmptyString(asset.asset_type);
  } else if (node.category === 'external') {
    const ext = raw as ExternalDependencyRaw;
    packageName = asNonEmptyString(ext.packageName) ?? node.label;
  }

  const hasAny =
    props.length > 0 ||
    apiEndpoints.length > 0 ||
    databaseEntities.length > 0 ||
    functionalityType !== null ||
    cssSelectors.length > 0 ||
    cssVariables.length > 0 ||
    cssClasses.length > 0 ||
    stylingMethodology !== null ||
    potentialOverrides.length > 0 ||
    assetType !== null ||
    packageName !== null;

  const level2: InspectorLevel2 = {
    props,
    apiEndpoints,
    databaseEntities,
    functionalityType,
    cssSelectors,
    cssVariables,
    cssClasses,
    stylingMethodology,
    potentialOverrides,
    assetType,
    packageName,
    hasAny,
  };

  const nodesById = new Map<string, GraphNode>();
  for (const candidate of graph.nodes) {
    nodesById.set(candidate.id, candidate);
  }

  const incoming: InspectorRelation[] = [];
  const outgoing: InspectorRelation[] = [];

  for (const edge of graph.edges) {
    if (edge.target === node.id) {
      const sourceNode = nodesById.get(edge.source);
      if (sourceNode) {
        incoming.push({
          nodeId: sourceNode.id,
          label: sourceNode.label,
          category: sourceNode.category,
          kind: edge.kind,
        });
      }
    }
    if (edge.source === node.id) {
      const targetNode = nodesById.get(edge.target);
      if (targetNode) {
        outgoing.push({
          nodeId: targetNode.id,
          label: targetNode.label,
          category: targetNode.category,
          kind: edge.kind,
        });
      }
    }
  }

  incoming.sort(compareRelations);
  outgoing.sort(compareRelations);

  const issues = graph.issues.filter(
    (issue) => issue.recordId === node.id || issue.targetId === node.id
  );

  const level3: InspectorLevel3 = {
    incoming,
    outgoing,
    issues,
  };

  const level4: InspectorLevel4 = {
    implementationNotes:
      'implementation_notes' in raw ? (asNonEmptyString(raw.implementation_notes) ?? '') : '',
    fileHash: 'file_hash' in raw ? asNonEmptyString(raw.file_hash) : null,
    fileHashes: 'file_hashes' in raw ? normalizeFileHashes(raw.file_hashes) : {},
    rawJson: safeRawJson(raw),
  };

  return { level1, level2, level3, level4 };
}
