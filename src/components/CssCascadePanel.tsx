import { useMemo, useState } from 'react';
import type {
  CssCascadeAnalysis,
  CssCascadeSelection,
  CssOverrideKind,
} from '../lib/cssCascade';
import { CATEGORY_HEX } from '../lib/graphLayout';
import type { GraphNode } from '../types/registry';

export interface CssCascadePanelProps {
  analysis: CssCascadeAnalysis;
  selection: CssCascadeSelection;
  nodeLookup: ReadonlyMap<string, GraphNode>;
  onChangeSelection: (next: CssCascadeSelection) => void;
  onNavigateNode: (nodeId: string) => void;
  onClose: () => void;
}

type CssTab = 'stylesheets' | 'variables' | 'selectors' | 'overrides';

const OVERRIDE_LABEL: Record<CssOverrideKind, string> = {
  explicit_override: 'Explicit Override',
  selector_collision: 'Selector Collision',
  shared_variable: 'Shared Variable',
};

function matchesQuery(q: string, values: Array<string | null | undefined>): boolean {
  if (!q) return true;
  for (const val of values) {
    if (val && val.toLowerCase().includes(q)) return true;
  }
  return false;
}

export function CssCascadePanel({
  analysis,
  selection,
  nodeLookup,
  onChangeSelection,
  onNavigateNode,
  onClose,
}: CssCascadePanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<CssTab>('stylesheets');
  const [query, setQuery] = useState('');

  const normalizedQuery = query.trim().toLowerCase();

  const filteredStylesheets = useMemo(
    () =>
      analysis.stylesheets.filter((sheet) =>
        matchesQuery(normalizedQuery, [
          sheet.id,
          sheet.label,
          sheet.fileLocation,
          sheet.methodology,
          ...sheet.variables,
          ...sheet.selectors,
        ])
      ),
    [analysis.stylesheets, normalizedQuery]
  );

  const filteredVariables = useMemo(
    () =>
      analysis.variables.filter((entry) =>
        matchesQuery(normalizedQuery, [
          entry.variable,
          ...entry.stylesheetIds,
          ...entry.consumerIds,
        ])
      ),
    [analysis.variables, normalizedQuery]
  );

  const filteredSelectors = useMemo(
    () =>
      analysis.selectors.filter((entry) =>
        matchesQuery(normalizedQuery, [
          entry.selector,
          ...entry.stylesheetIds,
          ...entry.matchedConsumerIds,
        ])
      ),
    [analysis.selectors, normalizedQuery]
  );

  const filteredOverrides = useMemo(
    () =>
      analysis.overrides.filter((entry) =>
        matchesQuery(normalizedQuery, [
          entry.token,
          entry.detail,
          entry.kind,
          ...entry.stylesheetIds,
          ...entry.affectedNodeIds,
        ])
      ),
    [analysis.overrides, normalizedQuery]
  );

  const renderAffectedChips = (
    nodeIds: string[],
    explicitSet?: ReadonlySet<string>,
    emptyText = 'No consumer nodes matched.'
  ) => {
    if (nodeIds.length === 0) {
      return <p className="ag-lens-empty-note">{emptyText}</p>;
    }

    return (
      <div className="ag-lens-chip-wrap">
        {nodeIds.map((nodeId) => {
          const node = nodeLookup.get(nodeId);
          const category = node?.category ?? 'components';
          const label = node?.label ?? nodeId;
          const provenance = explicitSet
            ? explicitSet.has(nodeId)
              ? 'explicit'
              : 'inferred'
            : null;

          return (
            <button
              key={nodeId}
              type="button"
              className="ag-lens-node-chip"
              onClick={() => onNavigateNode(nodeId)}
              title={`Focus ${label} (${nodeId})`}
            >
              <span
                className="ag-dot ag-node-circle"
                style={{ backgroundColor: CATEGORY_HEX[category] }}
                aria-hidden="true"
              />
              <span className="ag-lens-node-chip-label">{label}</span>
              {provenance ? (
                <span className="ag-rel-chip-kind">{provenance}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    );
  };

  const tabs: ReadonlyArray<{ id: CssTab; label: string; count: number }> = [
    { id: 'stylesheets', label: 'Stylesheets', count: analysis.stylesheets.length },
    { id: 'variables', label: 'Variables', count: analysis.variables.length },
    { id: 'selectors', label: 'Selectors', count: analysis.selectors.length },
    { id: 'overrides', label: 'Overrides', count: analysis.overrides.length },
  ];

  return (
    <aside className="ag-lens-panel" aria-label="CSS Cascade Explorer">
      <div className="ag-lens-panel-header">
        <div className="ag-lens-panel-identity">
          <span
            className="ag-dot ag-node-circle"
            style={{ backgroundColor: CATEGORY_HEX.stylesheets }}
            aria-hidden="true"
          />
          <div className="ag-lens-panel-titles">
            <h2 className="ag-lens-panel-title">CSS Cascade</h2>
            <span className="ag-lens-panel-sub tabular-nums">
              {analysis.stylesheets.length} sheet{analysis.stylesheets.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        <div className="ag-lens-panel-controls">
          <button
            type="button"
            className="ag-icon-btn"
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand CSS Cascade panel' : 'Collapse CSS Cascade panel'}
            title={collapsed ? 'Expand panel' : 'Collapse panel'}
            onClick={() => setCollapsed((prev) => !prev)}
          >
            {collapsed ? '▾' : '▴'}
          </button>
          <button
            type="button"
            className="ag-icon-btn"
            aria-label="Close CSS Cascade panel"
            title="Return to Architecture lens"
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </div>

      {!collapsed ? (
        analysis.stylesheets.length === 0 ? (
          <div className="ag-lens-panel-body">
            <p className="ag-lens-empty-note">
              No stylesheet records registered for this project.
            </p>
          </div>
        ) : (
          <div className="ag-lens-panel-body">
            <div className="ag-lens-filter-bar">
              <input
                type="search"
                className="ag-lens-search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter tokens, selectors, files…"
                aria-label="Filter tokens, selectors, files"
              />
              {selection.kind !== 'all' ? (
                <button
                  type="button"
                  className="ag-lens-reset-btn"
                  onClick={() => onChangeSelection({ kind: 'all' })}
                  title="Reset highlight to all stylesheets"
                >
                  All Stylesheets
                </button>
              ) : null}
            </div>

            <div className="ag-lens-tabs" role="tablist" aria-label="CSS Cascade sections">
              {tabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className="ag-lens-tab"
                    data-active={active ? 'true' : undefined}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    <span>{tab.label}</span>
                    <span className="ag-lens-tab-count tabular-nums">{tab.count}</span>
                  </button>
                );
              })}
            </div>

            <div className="ag-lens-scroll">
              {activeTab === 'stylesheets' ? (
                filteredStylesheets.length === 0 ? (
                  <p className="ag-lens-empty-note">No stylesheets match "{query}".</p>
                ) : (
                  <div className="ag-lens-list">
                    {filteredStylesheets.map((sheet) => {
                      const active =
                        selection.kind === 'stylesheet' &&
                        selection.stylesheetId === sheet.id;
                      const explicitSet = new Set(sheet.explicitAffectedIds);

                      return (
                        <div
                          key={sheet.id}
                          className="ag-lens-item-card"
                          data-active={active ? 'true' : undefined}
                        >
                          <button
                            type="button"
                            className="ag-lens-item-btn"
                            aria-pressed={active}
                            onClick={() =>
                              onChangeSelection({
                                kind: 'stylesheet',
                                stylesheetId: sheet.id,
                              })
                            }
                          >
                            <div className="ag-lens-item-top">
                              <span className="ag-lens-item-title">{sheet.label}</span>
                              {sheet.methodology ? (
                                <span className="ag-inspector-badge">
                                  {sheet.methodology}
                                </span>
                              ) : null}
                            </div>
                            <div className="ag-lens-item-meta tabular-nums">
                              <span className="ag-inspector-token">
                                {sheet.explicitAffectedIds.length} explicit
                              </span>
                              <span className="ag-inspector-token">
                                {sheet.inferredAffectedIds.length} inferred
                              </span>
                              <span className="ag-lens-meta-muted">
                                {sheet.variables.length} vars · {sheet.selectors.length} sel
                              </span>
                            </div>
                          </button>

                          {active ? (
                            <div className="ag-lens-item-expanded">
                              {renderAffectedChips(
                                sheet.allAffectedIds,
                                explicitSet,
                                'No explicit or inferred affected nodes matched.'
                              )}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )
              ) : null}

              {activeTab === 'variables' ? (
                filteredVariables.length === 0 ? (
                  <p className="ag-lens-empty-note">No CSS variables match "{query}".</p>
                ) : (
                  <div className="ag-lens-list">
                    {filteredVariables.map((entry) => {
                      const active =
                        selection.kind === 'variable' &&
                        selection.variable === entry.variable;
                      return (
                        <div
                          key={entry.variable}
                          className="ag-lens-item-card"
                          data-active={active ? 'true' : undefined}
                        >
                          <button
                            type="button"
                            className="ag-lens-item-btn"
                            aria-pressed={active}
                            onClick={() =>
                              onChangeSelection({
                                kind: 'variable',
                                variable: entry.variable,
                              })
                            }
                          >
                            <div className="ag-lens-item-top">
                              <code className="ag-inline-code">{entry.variable}</code>
                            </div>
                            <div className="ag-lens-item-meta tabular-nums">
                              <span>
                                {entry.stylesheetIds.length} sheet
                                {entry.stylesheetIds.length === 1 ? '' : 's'}
                              </span>
                              <span>·</span>
                              <span>
                                {entry.consumerIds.length} consumer
                                {entry.consumerIds.length === 1 ? '' : 's'}
                              </span>
                            </div>
                          </button>
                          {active && entry.consumerIds.length > 0 ? (
                            <div className="ag-lens-item-expanded">
                              {renderAffectedChips(entry.consumerIds)}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )
              ) : null}

              {activeTab === 'selectors' ? (
                filteredSelectors.length === 0 ? (
                  <p className="ag-lens-empty-note">No CSS selectors match "{query}".</p>
                ) : (
                  <div className="ag-lens-list">
                    {filteredSelectors.map((entry) => {
                      const active =
                        selection.kind === 'selector' &&
                        selection.selector === entry.selector;
                      return (
                        <div
                          key={entry.selector}
                          className="ag-lens-item-card"
                          data-active={active ? 'true' : undefined}
                        >
                          <button
                            type="button"
                            className="ag-lens-item-btn"
                            aria-pressed={active}
                            onClick={() =>
                              onChangeSelection({
                                kind: 'selector',
                                selector: entry.selector,
                              })
                            }
                          >
                            <div className="ag-lens-item-top">
                              <code className="ag-inline-code">{entry.selector}</code>
                            </div>
                            <div className="ag-lens-item-meta tabular-nums">
                              <span>
                                {entry.matchedConsumerIds.length} consumer
                                {entry.matchedConsumerIds.length === 1 ? '' : 's'}
                              </span>
                              <span>·</span>
                              <span>
                                {entry.stylesheetIds.length} sheet
                                {entry.stylesheetIds.length === 1 ? '' : 's'}
                              </span>
                            </div>
                          </button>
                          {active && entry.matchedConsumerIds.length > 0 ? (
                            <div className="ag-lens-item-expanded">
                              {renderAffectedChips(entry.matchedConsumerIds)}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )
              ) : null}

              {activeTab === 'overrides' ? (
                filteredOverrides.length === 0 ? (
                  <p className="ag-lens-empty-note">
                    {analysis.overrides.length === 0
                      ? 'No override conflicts or shared CSS variables detected.'
                      : `No overrides match "${query}".`}
                  </p>
                ) : (
                  <div className="ag-lens-list">
                    {filteredOverrides.map((entry) => {
                      const active =
                        selection.kind === 'override' && selection.id === entry.id;
                      const isWarningKind =
                        entry.kind === 'explicit_override' ||
                        entry.kind === 'selector_collision';

                      return (
                        <div
                          key={entry.id}
                          className="ag-lens-item-card"
                          data-active={active ? 'true' : undefined}
                        >
                          <button
                            type="button"
                            className="ag-lens-item-btn"
                            aria-pressed={active}
                            onClick={() =>
                              onChangeSelection({ kind: 'override', id: entry.id })
                            }
                          >
                            <div className="ag-lens-item-top">
                              <span
                                className={
                                  isWarningKind
                                    ? 'ag-status-badge'
                                    : 'ag-inspector-token'
                                }
                                data-status={isWarningKind ? 'stale' : undefined}
                                data-override-kind={entry.kind}
                              >
                                {OVERRIDE_LABEL[entry.kind]}
                              </span>
                              <code className="ag-inline-code">{entry.token}</code>
                            </div>
                            <div className="ag-lens-item-detail">{entry.detail}</div>
                          </button>
                          {active && entry.affectedNodeIds.length > 0 ? (
                            <div className="ag-lens-item-expanded">
                              {renderAffectedChips(entry.affectedNodeIds)}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )
              ) : null}
            </div>
          </div>
        )
      ) : null}
    </aside>
  );
}
