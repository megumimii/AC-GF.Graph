import { useMemo, useState } from 'react';
import type { HealthTelemetryResult } from '../lib/healthOverlay';
import type {
  DriftScanReport,
  HealthIssueItem,
  OperationLogEntry,
  ValidationReport,
} from '../types/telemetry';

export type TelemetryTab = 'issues' | 'operations';

export interface TelemetryDrawerProps {
  isOpen: boolean;
  activeTab: TelemetryTab;
  onChangeTab: (tab: TelemetryTab) => void;
  onClose: () => void;
  activeProjectId: string | null;
  health: HealthTelemetryResult;
  validationReport: ValidationReport | null;
  driftReport: DriftScanReport | null;
  isValidating: boolean;
  isScanning: boolean;
  validationError: string | null;
  onRunValidate: () => void;
  onRunDriftCheck: () => void;
  onRunIncrementalScan: () => void;
  onOpenReconcile?: () => void;
  onNavigateNode: (nodeId: string) => void;
  operations: OperationLogEntry[];
  isLoadingOperations: boolean;
  operationsError: string | null;
  operationsScope: 'project' | 'all';
  onChangeOperationsScope: (scope: 'project' | 'all') => void;
  onRefreshOperations: () => void;
}

type IssueFilter = 'all' | 'errors' | 'stale' | 'orphans' | 'unregistered';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatLocalTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
  );
}

function formatLocalTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function pickLatestCheckedAt(
  validationReport: ValidationReport | null,
  driftReport: DriftScanReport | null
): string | null {
  const valTs = validationReport?.checkedAt ?? null;
  const driftTs = driftReport?.checkedAt ?? null;
  if (!valTs) return driftTs;
  if (!driftTs) return valTs;
  const valMs = Date.parse(valTs);
  const driftMs = Date.parse(driftTs);
  if (Number.isNaN(valMs)) return driftTs;
  if (Number.isNaN(driftMs)) return valTs;
  return driftMs > valMs ? driftTs : valTs;
}

function getIssueStatusTone(item: HealthIssueItem): 'missing' | 'stale' | 'orphan' {
  if (item.severity === 'error') return 'missing';
  if (item.source === 'orphan' || item.code === 'ORPHAN_NODE') {
    return 'orphan';
  }
  return 'stale';
}

function getOperationStatusTone(
  status: string
): 'valid' | 'stale' | 'missing' | 'virtual' {
  switch (status.toUpperCase()) {
    case 'COMMITTED':
      return 'valid';
    case 'ROLLED_BACK':
      return 'stale';
    case 'FAILED':
      return 'missing';
    default:
      return 'virtual';
  }
}

function matchesIssueFilter(item: HealthIssueItem, filter: IssueFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'errors':
      return item.severity === 'error';
    case 'orphans':
      return item.source === 'orphan' || item.code === 'ORPHAN_NODE';
    case 'unregistered':
      return item.code === 'UNREGISTERED_FILE';
    case 'stale':
      return (
        item.severity !== 'error' &&
        item.source !== 'orphan' &&
        item.code !== 'ORPHAN_NODE' &&
        item.code !== 'UNREGISTERED_FILE'
      );
  }
}

export function TelemetryDrawer({
  isOpen,
  activeTab,
  onChangeTab,
  onClose,
  activeProjectId,
  health,
  validationReport,
  driftReport,
  isValidating,
  isScanning,
  validationError,
  onRunValidate,
  onRunDriftCheck,
  onRunIncrementalScan,
  onOpenReconcile,
  onNavigateNode,
  operations,
  isLoadingOperations,
  operationsError,
  operationsScope,
  onChangeOperationsScope,
  onRefreshOperations,
}: TelemetryDrawerProps) {
  const [issueFilter, setIssueFilter] = useState<IssueFilter>('all');

  const filterCounts = useMemo(() => {
    const counts: Record<IssueFilter, number> = {
      all: health.queue.length,
      errors: 0,
      stale: 0,
      orphans: 0,
      unregistered: 0,
    };
    for (const item of health.queue) {
      if (matchesIssueFilter(item, 'errors')) counts.errors += 1;
      if (matchesIssueFilter(item, 'stale')) counts.stale += 1;
      if (matchesIssueFilter(item, 'orphans')) counts.orphans += 1;
      if (matchesIssueFilter(item, 'unregistered')) counts.unregistered += 1;
    }
    return counts;
  }, [health.queue]);

  const filteredIssues = useMemo(
    () => health.queue.filter((item) => matchesIssueFilter(item, issueFilter)),
    [health.queue, issueFilter]
  );

  if (!isOpen) return null;

  const latestCheckedAt = pickLatestCheckedAt(validationReport, driftReport);

  const filterOptions: ReadonlyArray<{ id: IssueFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'errors', label: 'Errors' },
    { id: 'stale', label: 'Stale/Drift' },
    { id: 'orphans', label: 'Orphans' },
    { id: 'unregistered', label: 'Unregistered' },
  ];

  return (
    <section
      className="ag-telemetry-drawer"
      aria-label="Telemetry & Operations Drawer"
    >
      <header className="ag-drawer-header">
        <div className="ag-drawer-tabs" role="tablist" aria-label="Telemetry sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'issues'}
            className="ag-drawer-tab"
            data-active={activeTab === 'issues' ? 'true' : undefined}
            onClick={() => onChangeTab('issues')}
          >
            <span>Issues Queue</span>
            <span className="ag-inspector-badge tabular-nums">
              {health.counts.totalQueue}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'operations'}
            className="ag-drawer-tab"
            data-active={activeTab === 'operations' ? 'true' : undefined}
            onClick={() => onChangeTab('operations')}
          >
            <span>Operations Log</span>
            <span className="ag-inspector-badge tabular-nums">
              {operations.length}
            </span>
          </button>
        </div>

        <div className="ag-drawer-actions">
          {activeTab === 'issues' ? (
            <>
              {latestCheckedAt ? (
                <span
                  className="ag-drawer-timestamp tabular-nums"
                  title={`Last checked at ${latestCheckedAt}`}
                >
                  Checked {formatLocalTime(latestCheckedAt)}
                </span>
              ) : null}

              <button
                type="button"
                className="ag-btn"
                onClick={onRunValidate}
                disabled={isValidating || isScanning || !activeProjectId}
                title="Read-only check via registry_validator.py --json"
              >
                {isValidating ? 'Validating…' : 'Validate'}
              </button>

              <button
                type="button"
                className="ag-btn"
                onClick={onRunDriftCheck}
                disabled={isValidating || isScanning || !activeProjectId}
                title="Read-only drift preview via project_scanner.py --incremental --dry-run"
              >
                Check Drift
              </button>

              <button
                type="button"
                className="ag-btn ag-btn-primary"
                onClick={onRunIncrementalScan}
                disabled={isScanning || isValidating || !activeProjectId}
                title="Mutating sync via project_scanner.py --incremental (creates backup)"
              >
                {isScanning ? 'Syncing…' : 'Sync Incremental'}
              </button>

              {onOpenReconcile ? (
                <button
                  type="button"
                  className="ag-btn"
                  onClick={onOpenReconcile}
                  disabled={!activeProjectId}
                  title="Open Backups, Rollback & Full Reconciliation view"
                >
                  Reconcile…
                </button>
              ) : null}
            </>
          ) : (
            <>
              <div
                className="ag-seg-group"
                role="group"
                aria-label="Operations log project scope"
              >
                <button
                  type="button"
                  className="ag-seg-btn"
                  data-active={operationsScope === 'project' ? 'true' : undefined}
                  aria-pressed={operationsScope === 'project'}
                  onClick={() => onChangeOperationsScope('project')}
                >
                  Active Project
                </button>
                <button
                  type="button"
                  className="ag-seg-btn"
                  data-active={operationsScope === 'all' ? 'true' : undefined}
                  aria-pressed={operationsScope === 'all'}
                  onClick={() => onChangeOperationsScope('all')}
                >
                  All Projects
                </button>
              </div>

              <button
                type="button"
                className="ag-btn"
                onClick={onRefreshOperations}
                disabled={isLoadingOperations}
                title="Reload entries from backups/operations.log"
              >
                {isLoadingOperations ? 'Refreshing…' : 'Refresh'}
              </button>
            </>
          )}

          <button
            type="button"
            className="ag-icon-btn"
            aria-label="Close telemetry drawer"
            title="Close drawer"
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </header>

      {activeTab === 'issues' ? (
        <div className="ag-drawer-body">
          <div className="ag-drawer-filter-row" role="group" aria-label="Filter issues">
            {filterOptions.map((opt) => {
              const active = issueFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  className="ag-seg-btn ag-drawer-filter-chip"
                  data-active={active ? 'true' : undefined}
                  aria-pressed={active}
                  onClick={() => setIssueFilter(opt.id)}
                >
                  <span>{opt.label}</span>
                  <span className="ag-lens-tab-count tabular-nums">
                    {filterCounts[opt.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {validationError ? (
            <div className="ag-banner-error" role="alert">
              {validationError}
            </div>
          ) : null}

          <div className="ag-drawer-scroll">
            {filteredIssues.length === 0 ? (
              health.queue.length === 0 ? (
                <div className="ag-clean-health">
                  <span className="ag-status-badge" data-status="valid">
                    Clean
                  </span>
                  <span>All checks clean</span>
                </div>
              ) : (
                <p className="ag-lens-empty-note">
                  No issues match the selected filter.
                </p>
              )
            ) : (
              <ul className="ag-issue-list">
                {filteredIssues.map((item) => {
                  const targetNodeId = item.nodeId;
                  return (
                    <li key={item.id} className="ag-issue-row">
                      <span
                        className="ag-status-badge ag-status-badge-mono"
                        data-status={getIssueStatusTone(item)}
                      >
                        {item.code}
                      </span>
                      <span className="ag-inspector-badge">{item.source}</span>

                      <div className="ag-issue-content">
                        <div className="ag-issue-target">
                          {targetNodeId !== null ? (
                            <>
                              <button
                                type="button"
                                className="ag-issue-target-btn"
                                onClick={() => onNavigateNode(targetNodeId)}
                                title={`Focus node ${targetNodeId}`}
                              >
                                {targetNodeId}
                              </button>
                              {item.filePath && item.filePath !== targetNodeId ? (
                                <code className="ag-inspector-mono ag-issue-filepath">
                                  {item.filePath}
                                </code>
                              ) : null}
                            </>
                          ) : (
                            <>
                              <code className="ag-inspector-mono">
                                {item.filePath ?? item.category}
                              </code>
                              {item.code === 'UNREGISTERED_FILE' ? (
                                <span className="ag-inspector-badge">unregistered</span>
                              ) : null}
                            </>
                          )}
                        </div>
                        <span className="ag-issue-msg">{item.message}</span>
                      </div>

                      {targetNodeId !== null ? (
                        <button
                          type="button"
                          className="ag-btn ag-issue-locate-btn"
                          onClick={() => onNavigateNode(targetNodeId)}
                        >
                          Locate
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <div className="ag-drawer-body">
          {operationsError ? (
            <div className="ag-banner-error" role="alert">
              {operationsError}
            </div>
          ) : null}

          <div className="ag-drawer-scroll">
            {isLoadingOperations && operations.length === 0 ? (
              <p className="ag-lens-empty-note">Loading operations log…</p>
            ) : operations.length === 0 ? (
              <p className="ag-lens-empty-note">
                No entries recorded in{' '}
                <code className="ag-inline-code">backups/operations.log</code> yet.
              </p>
            ) : (
              <ul className="ag-ops-list">
                {operations.map((entry, idx) => (
                  <li
                    key={`${entry.timestamp}-${entry.operation}-${entry.project}-${idx}`}
                    className="ag-ops-row"
                  >
                    <div className="ag-ops-main">
                      <span
                        className="ag-status-badge"
                        data-status={getOperationStatusTone(entry.status)}
                      >
                        {entry.status}
                      </span>
                      <span
                        className="ag-ops-time tabular-nums"
                        title={entry.timestamp}
                      >
                        {formatLocalTimestamp(entry.timestamp)}
                      </span>
                      <code className="ag-inline-code">{entry.operation}</code>
                      <span className="ag-inspector-badge">{entry.project}</span>
                      {entry.details ? (
                        <span className="ag-ops-details">{entry.details}</span>
                      ) : null}
                    </div>

                    {entry.modified_files.length > 0 ? (
                      <details className="ag-ops-files">
                        <summary className="ag-ops-files-summary tabular-nums">
                          {entry.modified_files.length} modified file
                          {entry.modified_files.length === 1 ? '' : 's'}
                        </summary>
                        <ul className="ag-ops-file-list">
                          {entry.modified_files.map((file) => (
                            <li key={file}>
                              <code className="ag-inspector-mono">{file}</code>
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
