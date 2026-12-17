import type { GraphEdge, GraphNode, NormalizedGraph } from '../types/registry';
import type {
  DriftScanReport,
  GraphLensOverlay,
  HealthIssueItem,
  HealthIssueSeverity,
  NodeHealthStatus,
  NodeHealthSummary,
  ValidationReport,
} from '../types/telemetry';

export interface HealthCounts {
  missing: number;
  stale: number;
  orphan: number;
  unregistered: number;
  valid: number;
  errors: number;
  warnings: number;
  totalQueue: number;
}

export interface HealthTelemetryResult {
  nodeHealth: ReadonlyMap<string, NodeHealthSummary>;
  queue: HealthIssueItem[];
  counts: HealthCounts;
}

const STATUS_RANK: Record<NodeHealthStatus, number> = {
  virtual: -1,
  valid: 0,
  orphan: 1,
  stale: 2,
  missing: 3,
};

const SEVERITY_RANK: Record<HealthIssueSeverity, number> = {
  info: 0,
  warning: 1,
  error: 2,
};

export const HEALTH_STATUS_HEX: Record<NodeHealthStatus, string> = {
  missing: '#ef4444',
  stale: '#f59e0b',
  orphan: '#64748b',
  valid: '#22c55e',
  virtual: '#475569',
};

const MISSING_EDGE_HEX = '#7f1d1d';
const STALE_EDGE_HEX = '#78350f';

function normalizeRelPath(value: string): string {
  return value.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

function isEntryPointNode(node: GraphNode, entryPoints: ReadonlySet<string>): boolean {
  if (entryPoints.size === 0) return false;
  if (entryPoints.has(normalizeRelPath(node.id))) return true;
  if (node.fileLocation && entryPoints.has(normalizeRelPath(node.fileLocation))) return true;
  return node.relevantFiles.some((file) => entryPoints.has(normalizeRelPath(file)));
}

/**
 * Unifies static graph diagnostics, ValidationReport, DriftScanReport, and
 * client-side orphan detection into deduplicated node statuses and an Issues Queue.
 */
export function computeHealthTelemetry(
  graph: NormalizedGraph,
  validation: ValidationReport | null,
  drift: DriftScanReport | null
): HealthTelemetryResult {
  const nodeLookup = new Map<string, GraphNode>();
  const nodeStatusById = new Map<string, NodeHealthStatus>();

  for (const node of graph.nodes) {
    nodeLookup.set(node.id, node);
    if (node.category === 'external') {
      nodeStatusById.set(node.id, 'virtual');
    } else if (node.fileStatus === 'missing') {
      nodeStatusById.set(node.id, 'missing');
    } else {
      nodeStatusById.set(node.id, 'valid');
    }
  }

  const entryPoints = new Set<string>();
  for (const entry of graph.projectInfo?.entry_points ?? []) {
    if (typeof entry === 'string') {
      const normalized = normalizeRelPath(entry);
      if (normalized) entryPoints.add(normalized);
    }
  }

  const issueByKey = new Map<string, HealthIssueItem>();

  function promoteNodeStatus(nodeId: string | null, nextStatus: NodeHealthStatus): void {
    if (!nodeId) return;
    const node = nodeLookup.get(nodeId);
    if (!node || node.category === 'external') return;
    const current = nodeStatusById.get(nodeId) ?? 'valid';
    if (STATUS_RANK[nextStatus] > STATUS_RANK[current]) {
      nodeStatusById.set(nodeId, nextStatus);
    }
  }

  function upsertIssue(dedupeKey: string, item: HealthIssueItem): void {
    const existing = issueByKey.get(dedupeKey);
    if (!existing || SEVERITY_RANK[item.severity] > SEVERITY_RANK[existing.severity]) {
      issueByKey.set(dedupeKey, item);
    }
  }

  // 1. Static graph issues
  for (const issue of graph.issues) {
    const node = nodeLookup.get(issue.recordId) ?? null;
    const nodeId = node ? node.id : null;
    const filePath = node?.fileLocation ?? null;
    promoteNodeStatus(nodeId, 'missing');

    if (issue.type === 'missing_file') {
      const dedupeKey = `${nodeId ?? (filePath ? normalizeRelPath(filePath) : issue.recordId)}::missing_file`;
      upsertIssue(dedupeKey, {
        id: dedupeKey,
        severity: 'error',
        source: 'static',
        code: 'MISSING_SOURCE_FILE',
        nodeId,
        category: issue.category,
        filePath,
        message: issue.message,
      });
    } else {
      const dedupeKey = `${nodeId ?? issue.recordId}::broken_ref::${issue.targetId ?? issue.message}`;
      upsertIssue(dedupeKey, {
        id: dedupeKey,
        severity: 'error',
        source: 'static',
        code: 'BROKEN_REFERENCE',
        nodeId,
        category: issue.category,
        filePath,
        message: issue.message,
      });
    }
  }

  // 2. Python validator report
  if (validation) {
    for (const issue of validation.errors) {
      const node = nodeLookup.get(issue.record_id) ?? null;
      const nodeId = node ? node.id : null;
      const filePath = node?.fileLocation ?? null;
      promoteNodeStatus(nodeId, 'missing');

      const dedupeKey =
        issue.code === 'MISSING_SOURCE_FILE'
          ? `${nodeId ?? (normalizeRelPath(issue.record_id) || 'project')}::missing_file`
          : `${nodeId ?? (normalizeRelPath(issue.record_id) || 'project')}::${issue.code}::${issue.message}`;

      upsertIssue(dedupeKey, {
        id: dedupeKey,
        severity: 'error',
        source: 'validator',
        code: issue.code,
        nodeId,
        category: issue.category,
        filePath,
        message: issue.message,
      });
    }

    for (const issue of validation.warnings) {
      if (issue.code === 'UNREGISTERED_FILE') {
        const normPath = normalizeRelPath(issue.record_id) || issue.record_id;
        const dedupeKey = `${normPath}::unregistered`;
        upsertIssue(dedupeKey, {
          id: dedupeKey,
          severity: 'warning',
          source: 'validator',
          code: 'UNREGISTERED_FILE',
          nodeId: null,
          category: issue.category || 'filesystem',
          filePath: normPath,
          message: issue.message,
        });
        continue;
      }

      const node = nodeLookup.get(issue.record_id) ?? null;
      const nodeId = node ? node.id : null;
      const filePath = node?.fileLocation ?? null;

      if (issue.code === 'MISSING_SOURCE_FILE') {
        promoteNodeStatus(nodeId, 'missing');
        const dedupeKey = `${nodeId ?? (normalizeRelPath(issue.record_id) || 'project')}::missing_file`;
        upsertIssue(dedupeKey, {
          id: dedupeKey,
          severity: 'warning',
          source: 'validator',
          code: issue.code,
          nodeId,
          category: issue.category,
          filePath,
          message: issue.message,
        });
        continue;
      }

      promoteNodeStatus(nodeId, 'stale');
      const dedupeKey =
        issue.code === 'OUTDATED_PATH' && nodeId
          ? `${nodeId}::stale_drift`
          : `${nodeId ?? (normalizeRelPath(issue.record_id) || 'project')}::${issue.code}::${issue.message}`;

      upsertIssue(dedupeKey, {
        id: dedupeKey,
        severity: 'warning',
        source: 'validator',
        code: issue.code,
        nodeId,
        category: issue.category,
        filePath,
        message: issue.message,
      });
    }
  }

  // 3. Python scanner drift report
  if (drift) {
    for (const [cat, id, relPath] of drift.stale_records) {
      const node = nodeLookup.get(id) ?? null;
      const nodeId = node ? node.id : null;
      const normPath = normalizeRelPath(relPath) || relPath;
      promoteNodeStatus(nodeId, 'missing');

      const dedupeKey = `${nodeId ?? normPath}::missing_file`;
      upsertIssue(dedupeKey, {
        id: dedupeKey,
        severity: 'error',
        source: 'drift',
        code: 'MISSING_SOURCE_FILE',
        nodeId,
        category: cat,
        filePath: normPath,
        message: `Registered ${cat} file '${normPath}' for '${id}' is missing on disk.`,
      });
    }

    for (const [cat, id, relPath] of drift.modified_files) {
      const node = nodeLookup.get(id) ?? null;
      const nodeId = node ? node.id : null;
      const normPath = normalizeRelPath(relPath) || relPath;
      promoteNodeStatus(nodeId, 'stale');

      const dedupeKey = `${nodeId ?? normPath}::stale_drift`;
      upsertIssue(dedupeKey, {
        id: dedupeKey,
        severity: 'warning',
        source: 'drift',
        code: 'MODIFIED_FILE',
        nodeId,
        category: cat,
        filePath: normPath,
        message: `Source file '${normPath}' for '${id}' modified since last registry scan.`,
      });
    }

    for (const [cat, _id, relPath] of drift.new_files) {
      const normPath = normalizeRelPath(relPath) || relPath;
      const dedupeKey = `${normPath}::unregistered`;
      upsertIssue(dedupeKey, {
        id: dedupeKey,
        severity: 'warning',
        source: 'drift',
        code: 'UNREGISTERED_FILE',
        nodeId: null,
        category: cat || 'filesystem',
        filePath: normPath,
        message: `Tracked project file '${normPath}' is not registered.`,
      });
    }
  }

  // 4. Client-side orphan detection
  for (const node of graph.nodes) {
    if (node.category === 'external') continue;
    const status = nodeStatusById.get(node.id) ?? 'valid';
    if (status === 'missing' || status === 'stale') continue;

    if (node.inDegree === 0 && node.outDegree === 0 && !isEntryPointNode(node, entryPoints)) {
      promoteNodeStatus(node.id, 'orphan');
      const dedupeKey = `${node.id}::orphan`;
      upsertIssue(dedupeKey, {
        id: dedupeKey,
        severity: 'warning',
        source: 'orphan',
        code: 'ORPHAN_NODE',
        nodeId: node.id,
        category: node.category,
        filePath: node.fileLocation,
        message: `${node.category} record '${node.id}' has 0 incoming and 0 outgoing edges.`,
      });
    }
  }

  const queue = Array.from(issueByKey.values()).sort((a, b) => {
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) return sevDiff;
    const targetA = a.nodeId ?? a.filePath ?? '';
    const targetB = b.nodeId ?? b.filePath ?? '';
    const targetDiff = targetA.localeCompare(targetB);
    if (targetDiff !== 0) return targetDiff;
    const codeDiff = a.code.localeCompare(b.code);
    return codeDiff !== 0 ? codeDiff : a.id.localeCompare(b.id);
  });

  const issuesByNode = new Map<string, HealthIssueItem[]>();
  let unregistered = 0;
  let errors = 0;
  let warnings = 0;

  for (const item of queue) {
    if (item.code === 'UNREGISTERED_FILE') unregistered += 1;
    if (item.severity === 'error') errors += 1;
    else if (item.severity === 'warning') warnings += 1;

    if (item.nodeId) {
      let list = issuesByNode.get(item.nodeId);
      if (!list) {
        list = [];
        issuesByNode.set(item.nodeId, list);
      }
      list.push(item);
    }
  }

  const nodeHealth = new Map<string, NodeHealthSummary>();
  let missing = 0;
  let stale = 0;
  let orphan = 0;
  let valid = 0;

  for (const node of graph.nodes) {
    const status =
      nodeStatusById.get(node.id) ?? (node.category === 'external' ? 'virtual' : 'valid');
    if (status === 'missing') missing += 1;
    else if (status === 'stale') stale += 1;
    else if (status === 'orphan') orphan += 1;
    else if (status === 'valid') valid += 1;

    nodeHealth.set(node.id, {
      status,
      issues: issuesByNode.get(node.id) ?? [],
    });
  }

  return {
    nodeHealth,
    queue,
    counts: {
      missing,
      stale,
      orphan,
      unregistered,
      valid,
      errors,
      warnings,
      totalQueue: queue.length,
    },
  };
}

/**
 * Maps semantic node health statuses onto circular graph colors without dimming
 * healthy nodes so overall graph health remains immediately scannable.
 */
export function buildHealthLensOverlay(
  nodes: GraphNode[],
  nodeHealth: ReadonlyMap<string, NodeHealthSummary>,
  edges?: GraphEdge[]
): GraphLensOverlay {
  const nodeColorOverrides = new Map<string, string>();
  const highlightedNodeIds = new Set<string>();

  for (const node of nodes) {
    const status =
      nodeHealth.get(node.id)?.status ?? (node.category === 'external' ? 'virtual' : 'valid');
    nodeColorOverrides.set(node.id, HEALTH_STATUS_HEX[status]);
    if (status === 'missing' || status === 'stale' || status === 'orphan') {
      highlightedNodeIds.add(node.id);
    }
  }

  const highlightedEdgeIds = new Set<string>();
  const edgeColorOverrides = new Map<string, string>();

  if (edges) {
    for (const edge of edges) {
      const srcStatus = nodeHealth.get(edge.source)?.status;
      const tgtStatus = nodeHealth.get(edge.target)?.status;
      if (srcStatus === 'missing' || tgtStatus === 'missing') {
        highlightedEdgeIds.add(edge.id);
        edgeColorOverrides.set(edge.id, MISSING_EDGE_HEX);
      } else if (srcStatus === 'stale' || tgtStatus === 'stale') {
        highlightedEdgeIds.add(edge.id);
        edgeColorOverrides.set(edge.id, STALE_EDGE_HEX);
      }
    }
  }

  return {
    nodeColorOverrides,
    highlightedNodeIds: highlightedNodeIds.size > 0 ? highlightedNodeIds : undefined,
    highlightedEdgeIds: highlightedEdgeIds.size > 0 ? highlightedEdgeIds : undefined,
    edgeColorOverrides: edgeColorOverrides.size > 0 ? edgeColorOverrides : undefined,
    dimUnmatched: false,
  };
}
