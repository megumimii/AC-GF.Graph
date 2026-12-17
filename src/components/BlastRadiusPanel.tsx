import { useState } from 'react';
import type {
  BlastDirection,
  BlastMaxHops,
  BlastRadiusResult,
} from '../lib/blastRadius';
import { CATEGORY_HEX } from '../lib/graphLayout';
import type { GraphNode, NodeCategory } from '../types/registry';

export interface BlastRadiusPanelProps {
  rootNode: GraphNode | null;
  nodeLookup: ReadonlyMap<string, GraphNode>;
  result: BlastRadiusResult | null;
  direction: BlastDirection;
  maxHops: BlastMaxHops;
  onChangeDirection: (d: BlastDirection) => void;
  onChangeMaxHops: (h: BlastMaxHops) => void;
  onInspectNode: (nodeId: string) => void;
  onPivotRoot: (nodeId: string) => void;
  onClose: () => void;
}

const DIRECTION_OPTIONS: ReadonlyArray<{
  value: BlastDirection;
  label: string;
  title: string;
}> = [
  { value: 'reverse', label: 'Reverse', title: 'Reverse: what depends on this node' },
  { value: 'forward', label: 'Forward', title: 'Forward: what this node uses' },
  { value: 'both', label: 'Both', title: 'Both: combined reverse and forward impact' },
];

const DEPTH_OPTIONS: ReadonlyArray<{
  value: BlastMaxHops;
  label: string;
}> = [
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 'all', label: 'All' },
];

const CATEGORY_ORDER: ReadonlyArray<{ key: NodeCategory; label: string }> = [
  { key: 'pages', label: 'pages' },
  { key: 'components', label: 'components' },
  { key: 'functionalities', label: 'functionalities' },
  { key: 'stylesheets', label: 'stylesheets' },
  { key: 'assets', label: 'assets' },
  { key: 'external', label: 'external' },
];

function formatImpactPercent(ratio: number): string {
  const pct = ratio * 100;
  if (pct === 0) return '0%';
  if (pct < 1) return `${pct.toFixed(1)}%`;
  return `${Math.round(pct)}%`;
}

export function BlastRadiusPanel({
  rootNode,
  nodeLookup,
  result,
  direction,
  maxHops,
  onChangeDirection,
  onChangeMaxHops,
  onInspectNode,
  onPivotRoot,
  onClose,
}: BlastRadiusPanelProps) {
  const [collapsed, setCollapsed] = useState(false);

  const renderNodeRow = (nodeId: string, showHop: boolean) => {
    const node = nodeLookup.get(nodeId);
    const category = node?.category ?? 'external';
    const label = node?.label ?? nodeId;
    const hop = result?.hopByNode.get(nodeId);

    return (
      <div key={nodeId} className="ag-lens-node-row">
        <button
          type="button"
          className="ag-lens-node-btn"
          onClick={() => onInspectNode(nodeId)}
          title={`Inspect and focus ${label} (${nodeId})`}
        >
          <span
            className="ag-dot ag-node-circle"
            style={{ backgroundColor: CATEGORY_HEX[category] }}
            aria-hidden="true"
          />
          <span className="ag-lens-node-label">{label}</span>
          {showHop && hop !== undefined ? (
            <span className="ag-inspector-badge tabular-nums">H{hop}</span>
          ) : null}
          <span className="ag-rel-chip-kind">{category}</span>
        </button>
        <button
          type="button"
          className="ag-lens-pivot-btn"
          onClick={() => onPivotRoot(nodeId)}
          title={`Set ${label} as Blast Radius root`}
        >
          Root
        </button>
      </div>
    );
  };

  return (
    <aside className="ag-lens-panel" aria-label="Blast Radius Explorer">
      <div className="ag-lens-panel-header">
        <div className="ag-lens-panel-identity">
          <span
            className="ag-dot ag-node-circle"
            style={{
              backgroundColor: rootNode
                ? CATEGORY_HEX[rootNode.category]
                : 'var(--accent-purple)',
            }}
            aria-hidden="true"
          />
          <div className="ag-lens-panel-titles">
            <h2 className="ag-lens-panel-title" title={rootNode ? rootNode.id : 'Blast Radius'}>
              {rootNode ? rootNode.label : 'Blast Radius'}
            </h2>
            {rootNode ? (
              <span className="ag-lens-panel-sub">Blast Radius · {rootNode.category}</span>
            ) : null}
          </div>
        </div>

        <div className="ag-lens-panel-controls">
          <button
            type="button"
            className="ag-icon-btn"
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand Blast Radius panel' : 'Collapse Blast Radius panel'}
            title={collapsed ? 'Expand panel' : 'Collapse panel'}
            onClick={() => setCollapsed((prev) => !prev)}
          >
            {collapsed ? '▾' : '▴'}
          </button>
          <button
            type="button"
            className="ag-icon-btn"
            aria-label="Close Blast Radius panel"
            title="Return to Architecture lens"
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </div>

      {!collapsed ? (
        !rootNode || !result ? (
          <div className="ag-lens-panel-body">
            <p className="ag-lens-empty-note">
              Select any circular node on the graph or via{' '}
              <kbd className="ag-kbd-inline">Ctrl+K</kbd> to trace its blast radius.
            </p>
          </div>
        ) : (
          <div className="ag-lens-panel-body">
            <div className="ag-lens-control-row">
              <span className="ag-lens-control-label">Direction</span>
              <div
                className="ag-seg-group"
                role="group"
                aria-label="Blast radius direction"
              >
                {DIRECTION_OPTIONS.map((opt) => {
                  const active = direction === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className="ag-seg-btn"
                      data-active={active ? 'true' : undefined}
                      aria-pressed={active}
                      title={opt.title}
                      onClick={() => onChangeDirection(opt.value)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="ag-lens-control-row">
              <span className="ag-lens-control-label">Depth</span>
              <div
                className="ag-seg-group"
                role="group"
                aria-label="Blast radius hop depth"
              >
                {DEPTH_OPTIONS.map((opt) => {
                  const active = maxHops === opt.value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      className="ag-seg-btn tabular-nums"
                      data-active={active ? 'true' : undefined}
                      aria-pressed={active}
                      onClick={() => onChangeMaxHops(opt.value)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <dl className="ag-lens-metrics" aria-label="Blast radius impact summary">
              <div className="ag-lens-metric">
                <dt>Direct</dt>
                <dd className="tabular-nums">{result.directNodeIds.length}</dd>
              </div>
              <div className="ag-lens-metric">
                <dt>Transitive</dt>
                <dd className="tabular-nums">{result.transitiveNodeIds.length}</dd>
              </div>
              <div className="ag-lens-metric">
                <dt>Impact %</dt>
                <dd className="tabular-nums">{formatImpactPercent(result.impactRatio)}</dd>
              </div>
            </dl>

            {result.totalImpacted > 0 ? (
              <div className="ag-lens-cat-strip" aria-label="Impacted category breakdown">
                {CATEGORY_ORDER.filter((c) => result.byCategory[c.key] > 0).map((cat) => (
                  <span key={cat.key} className="ag-inspector-status tabular-nums">
                    <span
                      className="ag-dot"
                      style={{ backgroundColor: CATEGORY_HEX[cat.key] }}
                      aria-hidden="true"
                    />
                    <span>{cat.label}</span>
                    <strong>{result.byCategory[cat.key]}</strong>
                  </span>
                ))}
              </div>
            ) : null}

            <div className="ag-lens-scroll">
              {result.totalImpacted === 0 ? (
                <p className="ag-lens-empty-note">
                  No impacted nodes found for this direction and hop depth.
                </p>
              ) : (
                <>
                  {result.directNodeIds.length > 0 ? (
                    <div className="ag-lens-hop-group">
                      <div className="ag-inspector-group-label">
                        <span>Hop 1 — Direct</span>
                        <span className="tabular-nums">{result.directNodeIds.length}</span>
                      </div>
                      <div className="ag-lens-node-list">
                        {result.directNodeIds.map((nodeId) => renderNodeRow(nodeId, false))}
                      </div>
                    </div>
                  ) : null}

                  {result.transitiveNodeIds.length > 0 ? (
                    <div className="ag-lens-hop-group">
                      <div className="ag-inspector-group-label">
                        <span>Hop 2+ — Transitive</span>
                        <span className="tabular-nums">{result.transitiveNodeIds.length}</span>
                      </div>
                      <div className="ag-lens-node-list">
                        {result.transitiveNodeIds.map((nodeId) => renderNodeRow(nodeId, true))}
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>
        )
      ) : null}
    </aside>
  );
}
