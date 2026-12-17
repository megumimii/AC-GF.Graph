import {
  projectNodeInspector,
  type InspectorRelation,
} from './inspectorProjection';
import type { GraphNode, NormalizedGraph } from '../types/registry';
import type { NodeHealthSummary } from '../types/telemetry';

export type IdeUriScheme = 'vscode' | 'vscode-insiders' | 'cursor';

const DEFAULT_REGISTRY_MANAGER_PATH =
  '~/.gemini/config/skills/ProjectIntelligence/scripts/registry_manager.py';
const MAX_NEIGHBOR_TOKENS = 12;
const MAX_RELATION_LINES = 12;
const MAX_DIAGNOSTIC_LINES = 10;

function resolveRegistryManagerPath(piRoot?: string | null): string {
  const trimmed = typeof piRoot === 'string' ? piRoot.trim() : '';
  if (!trimmed) return DEFAULT_REGISTRY_MANAGER_PATH;
  const normalized = trimmed.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!normalized) return DEFAULT_REGISTRY_MANAGER_PATH;
  return `${normalized}/scripts/registry_manager.py`;
}

function quoteCliArg(value: string): string {
  if (/[\s"'`]/.test(value)) {
    return `"${value.replace(/"/g, '\\"')}"`;
  }
  return value;
}

function formatCappedList(items: string[], maxItems: number): string {
  if (items.length <= maxItems) return items.join(', ');
  const visible = items.slice(0, maxItems);
  return `${visible.join(', ')} (+${items.length - maxItems} more)`;
}

function formatRelationLines(relations: InspectorRelation[], maxItems: number): string[] {
  if (relations.length === 0) return ['- None'];
  const lines = relations
    .slice(0, maxItems)
    .map((rel) => `- ${rel.label} (\`${rel.category}:${rel.nodeId}\`, ${rel.kind})`);
  if (relations.length > maxItems) {
    lines.push(`- ... (+${relations.length - maxItems} more)`);
  }
  return lines;
}

function collectBatchGetTokens(
  node: GraphNode,
  incoming: InspectorRelation[],
  outgoing: InspectorRelation[]
): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();

  if (node.category !== 'external') {
    const selfToken = `${node.category}:${node.id}`;
    tokens.push(selfToken);
    seen.add(selfToken);
  }

  let neighborCount = 0;
  const maxLen = Math.max(incoming.length, outgoing.length);
  for (let i = 0; i < maxLen && neighborCount < MAX_NEIGHBOR_TOKENS; i++) {
    const candidates = [incoming[i], outgoing[i]];
    for (const rel of candidates) {
      if (!rel || neighborCount >= MAX_NEIGHBOR_TOKENS) continue;
      if (rel.category === 'external' || rel.nodeId === node.id) continue;
      const token = `${rel.category}:${rel.nodeId}`;
      if (seen.has(token)) continue;
      seen.add(token);
      tokens.push(token);
      neighborCount += 1;
    }
  }

  return tokens;
}

/**
 * Builds a ready-to-run `registry_manager.py batch-get` CLI command covering the
 * selected node and up to 12 direct 1-hop internal neighbors. Never passes
 * virtual `external` nodes to `batch-get`, falling back to `--level 1` search
 * when an external node has no internal callers or dependencies.
 */
export function buildBatchGetCommand(
  node: GraphNode,
  graph: NormalizedGraph,
  piRoot?: string | null
): string {
  const scriptPath = resolveRegistryManagerPath(piRoot);
  const projectId = graph.projectInfo.id.trim() || 'project';
  const projection = projectNodeInspector(node, graph);
  const tokens = collectBatchGetTokens(
    node,
    projection.level3.incoming,
    projection.level3.outgoing
  );

  if (tokens.length === 0) {
    const query =
      projection.level2.packageName ||
      node.label.trim() ||
      node.id.replace(/^ext:/, '');
    return `python "${scriptPath}" search ${quoteCliArg(projectId)} all ${quoteCliArg(query)} --level 1`;
  }

  const formattedTokens = tokens.map(quoteCliArg).join(' ');
  return `python "${scriptPath}" batch-get ${quoteCliArg(projectId)} all ${formattedTokens} --level 2`;
}

/**
 * Builds a compact, token-efficient Level 1-2 Markdown context snippet for the
 * selected node, including 1-hop incoming/outgoing neighbors and active diagnostics.
 */
export function buildCompactContextMarkdown(
  node: GraphNode,
  graph: NormalizedGraph,
  health?: NodeHealthSummary | null
): string {
  const { level1, level2, level3 } = projectNodeInspector(node, graph);
  const lines: string[] = [];

  lines.push(`# ${level1.label} (${level1.category}:${level1.id})`);

  const filesText =
    level1.relevantFiles.length > 0
      ? formatCappedList(
          level1.relevantFiles.map((file) => `\`${file}\``),
          8
        )
      : level1.fileLocation
        ? `\`${level1.fileLocation}\``
        : level1.fileStatus === 'virtual'
          ? 'none (virtual)'
          : 'none';
  lines.push(`- **Files:** ${filesText}`);

  const healthSuffix =
    health && health.status !== level1.fileStatus ? ` (health: ${health.status})` : '';
  lines.push(`- **Status:** ${level1.fileStatus}${healthSuffix}`);

  if (level1.description) {
    lines.push(`- **Description:** ${level1.description}`);
  }

  if (level2.hasAny) {
    lines.push('');
    lines.push('## Interface');
    if (level2.packageName) {
      lines.push(`- **Package:** ${level2.packageName}`);
    }
    if (level2.functionalityType) {
      lines.push(`- **Type:** ${level2.functionalityType}`);
    }
    if (level2.assetType) {
      lines.push(`- **Asset Type:** ${level2.assetType}`);
    }
    if (level2.props.length > 0) {
      const propTokens = level2.props.map((prop) =>
        prop.value ? `${prop.key}: ${prop.value}` : prop.key
      );
      lines.push(`- **Props:** ${formatCappedList(propTokens, 8)}`);
    }
    if (level2.apiEndpoints.length > 0) {
      lines.push(`- **API Endpoints:** ${formatCappedList(level2.apiEndpoints, 8)}`);
    }
    if (level2.databaseEntities.length > 0) {
      lines.push(`- **Database Entities:** ${formatCappedList(level2.databaseEntities, 8)}`);
    }
    if (level2.stylingMethodology) {
      lines.push(`- **Styling:** ${level2.stylingMethodology}`);
    }
    if (level2.cssSelectors.length > 0) {
      lines.push(`- **CSS Selectors:** ${formatCappedList(level2.cssSelectors, 10)}`);
    }
    if (level2.cssClasses.length > 0) {
      lines.push(`- **CSS Classes:** ${formatCappedList(level2.cssClasses, 10)}`);
    }
    if (level2.cssVariables.length > 0) {
      lines.push(`- **CSS Variables:** ${formatCappedList(level2.cssVariables, 10)}`);
    }
    if (level2.potentialOverrides.length > 0) {
      lines.push(`- **Potential Overrides:** ${formatCappedList(level2.potentialOverrides, 5)}`);
    }
  }

  lines.push('');
  lines.push('## Direct Incoming');
  lines.push(...formatRelationLines(level3.incoming, MAX_RELATION_LINES));

  lines.push('');
  lines.push('## Direct Outgoing');
  lines.push(...formatRelationLines(level3.outgoing, MAX_RELATION_LINES));

  const diagnosticLines: string[] = [];
  const seenMessages = new Set<string>();

  for (const issue of level3.issues) {
    const normalizedMsg = issue.message.trim().toLowerCase();
    if (!normalizedMsg || seenMessages.has(normalizedMsg)) continue;
    seenMessages.add(normalizedMsg);
    diagnosticLines.push(`- [${issue.type}] ${issue.message.trim()}`);
  }

  for (const issue of health?.issues ?? []) {
    const normalizedMsg = issue.message.trim().toLowerCase();
    if (!normalizedMsg || seenMessages.has(normalizedMsg)) continue;
    seenMessages.add(normalizedMsg);
    diagnosticLines.push(`- [${issue.code}] ${issue.message.trim()}`);
  }

  if (diagnosticLines.length > 0) {
    lines.push('');
    lines.push('## Diagnostics');
    lines.push(...diagnosticLines.slice(0, MAX_DIAGNOSTIC_LINES));
    if (diagnosticLines.length > MAX_DIAGNOSTIC_LINES) {
      lines.push(`- ... (+${diagnosticLines.length - MAX_DIAGNOSTIC_LINES} more)`);
    }
  }

  return lines.join('\n');
}

/**
 * Validates and formats a safe `<scheme>://file/...` IDE URI for opening a
 * project-relative file. Rejects missing inputs, URL protocols, drive escapes,
 * UNC paths, and `..` path traversal segments.
 */
export function buildIdeFileUri(
  rootPath: string | null | undefined,
  relPath: string | null | undefined,
  scheme: IdeUriScheme = 'vscode'
): string | null {
  if (typeof rootPath !== 'string' || typeof relPath !== 'string') {
    return null;
  }

  const rawRoot = rootPath.trim();
  const rawRel = relPath.trim();
  if (!rawRoot || !rawRel) return null;
  if (/[\0\r\n]/.test(rawRoot) || /[\0\r\n]/.test(rawRel)) return null;

  // Reject URL schemes in either input (e.g. http://, file://, vscode://, javascript:)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(rawRoot)) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawRel)) return null;

  // Reject UNC network paths or protocol-relative paths in relPath
  if (/^(\\\\|\/\/)/.test(rawRel)) return null;

  const rootSegments = rawRoot.replace(/\\/g, '/').split('/');
  if (rootSegments.some((segment) => segment === '..')) {
    return null;
  }

  const relSlash = rawRel.replace(/\\/g, '/');
  const rawRelSegments = relSlash.split('/');
  if (rawRelSegments.some((segment) => segment === '..')) {
    return null;
  }

  const cleanedRelSegments: string[] = [];
  for (const segment of rawRelSegments) {
    if (!segment || segment === '.') continue;
    cleanedRelSegments.push(segment);
  }
  if (cleanedRelSegments.length === 0) return null;

  const normalizedRoot = rawRoot
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  const normalizedRel = cleanedRelSegments.join('/');

  const joinedPath = normalizedRoot
    ? `${normalizedRoot}/${normalizedRel}`
    : normalizedRel;

  return `${scheme}://file/${joinedPath}`;
}
