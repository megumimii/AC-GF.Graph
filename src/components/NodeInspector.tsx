import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildBatchGetCommand,
  buildCompactContextMarkdown,
  buildIdeFileUri,
} from '../lib/agentContext';
import { CATEGORY_HEX } from '../lib/graphLayout';
import {
  projectNodeInspector,
  type InspectorRelation,
} from '../lib/inspectorProjection';
import type {
  FileStatus,
  GraphNode,
  NodeCategory,
  NormalizedGraph,
  RegistryDiagnostic,
} from '../types/registry';
import type {
  HealthIssueItem,
  NodeHealthStatus,
  NodeHealthSummary,
} from '../types/telemetry';

export interface NodeInspectorProps {
  node: GraphNode | null;
  graph: NormalizedGraph | null;
  isFocusActive: boolean;
  healthSummary?: NodeHealthSummary | null;
  isBlastRadiusActive?: boolean;
  projectRootPath?: string | null;
  piRoot?: string | null;
  onToggleFocus: () => void;
  onAnalyzeBlastRadius?: (nodeId: string) => void;
  onNavigateNode: (nodeId: string) => void;
  onCloseDrawer: () => void;
}

const CATEGORY_LABELS: Record<NodeCategory, string> = {
  pages: 'Page',
  components: 'Component',
  functionalities: 'Functionality',
  stylesheets: 'Stylesheet',
  assets: 'Asset',
  external: 'External',
};

const FILE_STATUS_LABEL: Record<FileStatus, string> = {
  valid: 'Verified on disk',
  unverified: 'Unverified status',
  missing: 'Missing file',
  virtual: 'Virtual / external node',
};

const HEALTH_STATUS_LABEL: Record<NodeHealthStatus, string> = {
  valid: 'Live health: valid',
  stale: 'Live health: stale or drift detected',
  orphan: 'Live health: orphan node (0 incoming/outgoing edges)',
  missing: 'Live health: missing file or validation error',
  virtual: 'Virtual / external node',
};

interface InspectorDiagnosticRow {
  key: string;
  badge: string;
  dataType: 'missing_file' | 'broken_reference' | 'stale' | 'orphan';
  message: string;
  isError: boolean;
}

function formatLiveDiagnosticBadge(item: HealthIssueItem): string {
  if (item.code === 'MISSING_SOURCE_FILE') return 'missing';
  if (item.code === 'ORPHAN_NODE') return 'orphan';
  if (item.code === 'MODIFIED_FILE' || item.code === 'OUTDATED_PATH') return 'stale';
  if (item.code === 'BROKEN_REFERENCE' || item.code === 'BROKEN_RELATIONSHIP') {
    return 'broken ref';
  }
  return item.code.toLowerCase().replace(/_/g, ' ');
}

function mergeInspectorDiagnostics(
  nodeId: string,
  staticIssues: RegistryDiagnostic[],
  liveIssues: HealthIssueItem[]
): InspectorDiagnosticRow[] {
  const rows: InspectorDiagnosticRow[] = [];
  const seenCodeMsg = new Set<string>();
  const seenMessages = new Set<string>();
  let hasStaticMissingForNode = false;

  for (let idx = 0; idx < staticIssues.length; idx++) {
    const issue = staticIssues[idx];
    const canonicalCode =
      issue.type === 'missing_file' ? 'MISSING_SOURCE_FILE' : 'BROKEN_REFERENCE';
    const normMsg = issue.message.trim().toLowerCase();
    if (issue.type === 'missing_file' && issue.recordId === nodeId) {
      hasStaticMissingForNode = true;
    }
    seenCodeMsg.add(`${canonicalCode}::${normMsg}`);
    seenMessages.add(normMsg);
    rows.push({
      key: `static-${issue.type}-${issue.targetId ?? idx}`,
      badge: issue.type === 'missing_file' ? 'missing' : 'broken ref',
      dataType: issue.type,
      message: issue.message,
      isError: true,
    });
  }

  for (const item of liveIssues) {
    const normMsg = item.message.trim().toLowerCase();
    if (seenCodeMsg.has(`${item.code}::${normMsg}`) || seenMessages.has(normMsg)) {
      continue;
    }
    if (item.code === 'MISSING_SOURCE_FILE' && hasStaticMissingForNode) {
      continue;
    }

    seenCodeMsg.add(`${item.code}::${normMsg}`);
    seenMessages.add(normMsg);

    const dataType: InspectorDiagnosticRow['dataType'] =
      item.severity === 'error'
        ? item.code === 'BROKEN_REFERENCE' ||
          item.code === 'BROKEN_RELATIONSHIP' ||
          item.code === 'INVALID_REFERENCE'
          ? 'broken_reference'
          : 'missing_file'
        : item.source === 'orphan' || item.code === 'ORPHAN_NODE'
          ? 'orphan'
          : 'stale';

    rows.push({
      key: `live-${item.id}`,
      badge: formatLiveDiagnosticBadge(item),
      dataType,
      message: item.message,
      isError: item.severity === 'error',
    });
  }

  return rows;
}

function formatEdgeKind(kind: InspectorRelation['kind']): string {
  return kind.replace(/_/g, ' ');
}

function RelationChips({
  title,
  relations,
  onNavigateNode,
}: {
  title: string;
  relations: InspectorRelation[];
  onNavigateNode: (nodeId: string) => void;
}) {
  if (relations.length === 0) return null;

  return (
    <div className="ag-inspector-group">
      <div className="ag-inspector-group-label">
        <span>{title}</span>
        <span className="tabular-nums">{relations.length}</span>
      </div>
      <div className="ag-rel-list">
        {relations.map((rel) => (
          <button
            key={`${rel.nodeId}-${rel.kind}`}
            type="button"
            className="ag-rel-chip"
            onClick={() => onNavigateNode(rel.nodeId)}
            title={`Select and center ${rel.label} (${rel.nodeId})`}
          >
            <span className="ag-rel-chip-main">
              <span
                className="ag-node-circle"
                style={{ backgroundColor: CATEGORY_HEX[rel.category] }}
                aria-hidden="true"
              />
              <span className="ag-rel-chip-label">{rel.label}</span>
            </span>
            <span className="ag-rel-chip-kind">{formatEdgeKind(rel.kind)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function TokenGroup({
  title,
  items,
  tone = 'neutral',
}: {
  title: string;
  items: string[];
  tone?: 'neutral' | 'warn';
}) {
  if (items.length === 0) return null;

  return (
    <div className="ag-inspector-group">
      <div className="ag-inspector-group-label">
        <span>{title}</span>
        <span className="tabular-nums">{items.length}</span>
      </div>
      <div className="ag-token-list">
        {items.map((item, index) => (
          <code
            key={`${title}-${index}`}
            className={tone === 'warn' ? 'ag-inspector-token ag-inspector-token-warn' : 'ag-inspector-token'}
          >
            {item}
          </code>
        ))}
      </div>
    </div>
  );
}

export function NodeInspector({
  node,
  graph,
  isFocusActive,
  healthSummary = null,
  isBlastRadiusActive = false,
  projectRootPath = null,
  piRoot = null,
  onToggleFocus,
  onAnalyzeBlastRadius,
  onNavigateNode,
  onCloseDrawer,
}: NodeInspectorProps) {
  const [copiedAction, setCopiedAction] = useState<'context' | 'batch' | 'unavailable' | null>(
    null
  );
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setCopiedAction(null);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [node?.id]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleCopyAction(kind: 'context' | 'batch', payload: string) {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }

    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      setCopiedAction('unavailable');
      copyTimerRef.current = window.setTimeout(() => setCopiedAction(null), 1600);
      return;
    }

    try {
      await navigator.clipboard.writeText(payload);
      setCopiedAction(kind);
    } catch {
      setCopiedAction('unavailable');
    }

    copyTimerRef.current = window.setTimeout(() => {
      setCopiedAction(null);
      copyTimerRef.current = null;
    }, 1600);
  }
  const projection = useMemo(() => {
    if (!node || !graph) return null;
    return projectNodeInspector(node, graph);
  }, [node, graph]);

  const diagnostics = useMemo(() => {
    if (!projection) return [];
    return mergeInspectorDiagnostics(
      projection.level1.id,
      projection.level3.issues,
      healthSummary?.issues ?? []
    );
  }, [projection, healthSummary]);

  if (!node || !projection) {
    return (
      <aside className="ag-inspector" aria-label="Node Inspector">
        <div className="ag-inspector-empty">
          <button
            type="button"
            className="ag-icon-btn ag-inspector-empty-close"
            onClick={onCloseDrawer}
            aria-label="Collapse node inspector"
            title="Collapse inspector"
          >
            ×
          </button>
          <span className="ag-inspector-empty-orb" aria-hidden="true">
            <span className="ag-inspector-empty-core" />
          </span>
          <h2 className="ag-inspector-empty-title">No Node Selected</h2>
          <p className="ag-inspector-empty-tips">
            Click a circular node to inspect Levels 1–4 · Double-click to Focus 1-hop · Press{' '}
            <kbd className="ag-kbd-inline">Ctrl+K</kbd> to search
          </p>
        </div>
      </aside>
    );
  }

  const { level1, level2, level3, level4 } = projection;
  const inCount = level3.incoming.length;
  const outCount = level3.outgoing.length;
  const issueCount = diagnostics.length;
  const hasErrorIssue = diagnostics.some((item) => item.isError);
  const degreeCount = inCount + outCount;
  const fileHashEntries = Object.entries(level4.fileHashes);
  const primaryFile = level1.fileLocation ?? level1.relevantFiles[0] ?? null;
  const ideUri =
    node.category === 'external' ? null : buildIdeFileUri(projectRootPath, primaryFile);
  const ideDisabledTooltip =
    node.category === 'external'
      ? 'External package nodes have no local source file'
      : !projectRootPath
        ? 'Project root path unavailable (or disabled in snapshot mode)'
        : !primaryFile
          ? 'No source file recorded for this node'
          : 'Unable to construct a safe IDE file URI for this path';

  return (
    <aside className="ag-inspector" aria-label="Node Inspector">
      <header className="ag-inspector-header">
        <div className="ag-inspector-title-row">
          <div className="ag-inspector-identity">
            <span
              className="ag-node-circle ag-inspector-cat-dot"
              style={{ backgroundColor: CATEGORY_HEX[level1.category] }}
              aria-hidden="true"
            />
            <h2 className="ag-inspector-title" title={level1.label}>
              {level1.label}
            </h2>
          </div>

          <div className="ag-inspector-header-actions">
            {onAnalyzeBlastRadius ? (
              <button
                type="button"
                className={
                  isBlastRadiusActive
                    ? 'ag-inspector-focus-btn ag-inspector-blast-btn ag-inspector-focus-btn-active'
                    : 'ag-inspector-focus-btn ag-inspector-blast-btn'
                }
                aria-pressed={isBlastRadiusActive}
                aria-label="Blast Radius"
                onClick={() => onAnalyzeBlastRadius(level1.id)}
                title={
                  isBlastRadiusActive
                    ? 'Viewing Blast Radius for this node'
                    : 'Trace Blast Radius for this node'
                }
              >
                Blast
              </button>
            ) : null}
            <button
              type="button"
              className={
                isFocusActive
                  ? 'ag-inspector-focus-btn ag-inspector-focus-btn-active'
                  : 'ag-inspector-focus-btn'
              }
              aria-pressed={isFocusActive}
              onClick={onToggleFocus}
              title={
                isFocusActive
                  ? 'Exit 1-hop neighborhood Focus Mode'
                  : 'Isolate 1-hop neighborhood around this node'
              }
            >
              Focus
            </button>
            <button
              type="button"
              className="ag-icon-btn"
              onClick={onCloseDrawer}
              aria-label="Close node inspector"
              title="Close inspector"
            >
              ×
            </button>
          </div>
        </div>

        <div className="ag-inspector-badges">
          <span className="ag-inspector-badge">{CATEGORY_LABELS[level1.category]}</span>
          <span
            className="ag-status-badge"
            data-status={level1.fileStatus === 'unverified' ? 'stale' : level1.fileStatus}
            title={FILE_STATUS_LABEL[level1.fileStatus]}
          >
            {level1.fileStatus}
          </span>
          {healthSummary ? (
            <span
              className="ag-status-badge"
              data-status={healthSummary.status}
              title={HEALTH_STATUS_LABEL[healthSummary.status]}
            >
              health: {healthSummary.status}
            </span>
          ) : null}
          {level1.autoDiscovered ? (
            <span className="ag-inspector-badge">auto-discovered</span>
          ) : null}
        </div>
      </header>

      <dl className="ag-inspector-stats tabular-nums" aria-label="Node topology counts">
        <div className="ag-inspector-stat">
          <dt>In</dt>
          <dd>{inCount}</dd>
        </div>
        <div className="ag-inspector-stat">
          <dt>Out</dt>
          <dd>{outCount}</dd>
        </div>
        <div className="ag-inspector-stat">
          <dt>Issues</dt>
          <dd
            style={{
              color:
                issueCount > 0
                  ? hasErrorIssue
                    ? 'var(--status-missing)'
                    : 'var(--status-stale)'
                  : undefined,
            }}
          >
            {issueCount}
          </dd>
        </div>
        <div className="ag-inspector-stat">
          <dt>Degree</dt>
          <dd>{degreeCount}</dd>
        </div>
      </dl>

      <div className="ag-inspector-actions-bar" role="group" aria-label="Agent and IDE quick actions">
        <button
          type="button"
          className="ag-btn ag-inspector-action-btn"
          onClick={() => {
            if (!graph) return;
            void handleCopyAction(
              'context',
              buildCompactContextMarkdown(node, graph, healthSummary)
            );
          }}
          disabled={!graph}
          title="Copy compact Level 1–2 Markdown context and 1-hop neighbors"
        >
          {copiedAction === 'context'
            ? 'Copied'
            : copiedAction === 'unavailable'
              ? 'Unavailable'
              : 'Copy Context'}
        </button>

        <button
          type="button"
          className="ag-btn ag-inspector-action-btn"
          onClick={() => {
            if (!graph) return;
            void handleCopyAction('batch', buildBatchGetCommand(node, graph, piRoot));
          }}
          disabled={!graph}
          title="Copy ready-to-run registry_manager.py batch-get command"
        >
          {copiedAction === 'batch' ? 'Copied' : 'Copy batch-get'}
        </button>

        {ideUri ? (
          <a
            className="ag-btn ag-inspector-action-btn"
            href={ideUri}
            title={`Open ${primaryFile} in VS Code`}
          >
            Open in IDE
          </a>
        ) : (
          <button
            type="button"
            className="ag-btn ag-inspector-action-btn"
            disabled
            title={ideDisabledTooltip}
          >
            Open in IDE
          </button>
        )}
      </div>

      <div key={level1.id} className="ag-inspector-scroll">
        <details className="ag-inspector-section" open>
          <summary className="ag-inspector-summary">
            <span>L1 — Overview</span>
          </summary>
          <div className="ag-inspector-body">
            <div className="ag-inspector-kv">
              <span className="ag-inspector-key">ID</span>
              <code className="ag-inspector-mono">{level1.id}</code>
            </div>

            {level1.relevantFiles.length > 0 ? (
              <div className="ag-inspector-group">
                <span className="ag-inspector-group-label">
                  {level1.relevantFiles.length > 1 ? 'Relevant Files' : 'File Location'}
                </span>
                <div className="ag-inspector-files">
                  {level1.relevantFiles.map((file) => (
                    <code key={file} className="ag-inspector-mono ag-inspector-file-path">
                      {file}
                    </code>
                  ))}
                </div>
              </div>
            ) : level1.fileLocation ? (
              <div className="ag-inspector-group">
                <span className="ag-inspector-group-label">File Location</span>
                <code className="ag-inspector-mono ag-inspector-file-path">
                  {level1.fileLocation}
                </code>
              </div>
            ) : null}

            <div className="ag-inspector-group">
              <span className="ag-inspector-group-label">Description</span>
              <p className="ag-inspector-prose">
                {level1.description || 'No architectural description recorded.'}
              </p>
            </div>
          </div>
        </details>

        <details className="ag-inspector-section" open={level2.hasAny}>
          <summary className="ag-inspector-summary">
            <span>L2 — Interface</span>
          </summary>
          <div className="ag-inspector-body">
            {!level2.hasAny ? (
              <p className="ag-inspector-muted">No interface contract metadata recorded.</p>
            ) : (
              <>
                {level2.packageName ? (
                  <div className="ag-inspector-kv">
                    <span className="ag-inspector-key">Package</span>
                    <code className="ag-inspector-mono">{level2.packageName}</code>
                  </div>
                ) : null}

                {level2.functionalityType ? (
                  <div className="ag-inspector-kv">
                    <span className="ag-inspector-key">Type</span>
                    <code className="ag-inspector-mono">{level2.functionalityType}</code>
                  </div>
                ) : null}

                {level2.assetType ? (
                  <div className="ag-inspector-kv">
                    <span className="ag-inspector-key">Asset Type</span>
                    <code className="ag-inspector-mono">{level2.assetType}</code>
                  </div>
                ) : null}

                {level2.stylingMethodology ? (
                  <div className="ag-inspector-kv">
                    <span className="ag-inspector-key">Methodology</span>
                    <code className="ag-inspector-mono">{level2.stylingMethodology}</code>
                  </div>
                ) : null}

                {level2.props.length > 0 ? (
                  <div className="ag-inspector-group">
                    <div className="ag-inspector-group-label">
                      <span>Props</span>
                      <span className="tabular-nums">{level2.props.length}</span>
                    </div>
                    <div className="ag-prop-list">
                      {level2.props.map((prop) => (
                        <div key={prop.key} className="ag-prop-row">
                          <code className="ag-prop-key">{prop.key}</code>
                          {prop.value ? (
                            <code className="ag-prop-val">{prop.value}</code>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <TokenGroup title="API Endpoints" items={level2.apiEndpoints} />
                <TokenGroup title="Database Entities" items={level2.databaseEntities} />
                <TokenGroup title="CSS Variables" items={level2.cssVariables} />
                <TokenGroup title="CSS Classes" items={level2.cssClasses} />
                <TokenGroup title="CSS Selectors" items={level2.cssSelectors} />
                <TokenGroup
                  title="Potential Overrides"
                  items={level2.potentialOverrides}
                  tone="warn"
                />
              </>
            )}
          </div>
        </details>

        <details className="ag-inspector-section" open>
          <summary className="ag-inspector-summary">
            <span>L3 — Relationships</span>
            <span className="ag-inspector-summary-count tabular-nums">
              {inCount + outCount}
            </span>
          </summary>
          <div className="ag-inspector-body">
            {inCount === 0 && outCount === 0 && issueCount === 0 ? (
              <p className="ag-inspector-muted">No incoming or outgoing connections.</p>
            ) : (
              <>
                <RelationChips
                  title="Incoming"
                  relations={level3.incoming}
                  onNavigateNode={onNavigateNode}
                />
                <RelationChips
                  title="Outgoing"
                  relations={level3.outgoing}
                  onNavigateNode={onNavigateNode}
                />
                {issueCount > 0 ? (
                  <div className="ag-inspector-group">
                    <div className="ag-inspector-group-label">
                      <span>Diagnostics</span>
                      <span className="tabular-nums">{issueCount}</span>
                    </div>
                    <ul className="ag-inspector-issue-list">
                      {diagnostics.map((issue) => (
                        <li key={issue.key} className="ag-inspector-issue-item">
                          <span
                            className="ag-status-badge ag-diag-status"
                            data-status={
                              issue.dataType === 'missing_file' ||
                              issue.dataType === 'broken_reference'
                                ? 'missing'
                                : issue.dataType
                            }
                          >
                            {issue.badge}
                          </span>
                          <span className="ag-inspector-issue-msg">{issue.message}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </details>

        <details className="ag-inspector-section">
          <summary className="ag-inspector-summary">
            <span>L4 — Metadata &amp; Raw JSON</span>
          </summary>
          <div className="ag-inspector-body">
            {level4.implementationNotes ? (
              <div className="ag-inspector-group">
                <span className="ag-inspector-group-label">Implementation Notes</span>
                <p className="ag-inspector-prose">{level4.implementationNotes}</p>
              </div>
            ) : null}

            {level4.fileHash ? (
              <div className="ag-inspector-kv">
                <span className="ag-inspector-key">File Hash</span>
                <code className="ag-inspector-mono">{level4.fileHash}</code>
              </div>
            ) : null}

            {fileHashEntries.length > 0 ? (
              <div className="ag-inspector-group">
                <span className="ag-inspector-group-label">File Hashes</span>
                <div className="ag-prop-list">
                  {fileHashEntries.map(([path, hash]) => (
                    <div key={path} className="ag-prop-row">
                      <code className="ag-prop-key">{path}</code>
                      <code className="ag-prop-val">{hash}</code>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="ag-inspector-group">
              <span className="ag-inspector-group-label">Canonical Record JSON</span>
              <pre className="ag-inspector-json">
                <code>{level4.rawJson}</code>
              </pre>
            </div>
          </div>
        </details>
      </div>
    </aside>
  );
}
