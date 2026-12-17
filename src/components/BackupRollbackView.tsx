import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { computeRegistryDiff } from '../lib/registryDiff';
import type { CollectionCategory, ProjectRegistryBundle } from '../types/registry';
import type {
  BackupSnapshotSummary,
  ReconcileReport,
  RecordDiffKind,
} from '../types/telemetry';

export interface BackupRollbackViewProps {
  projectId: string | null;
  currentBundle: ProjectRegistryBundle | null;
  backups: BackupSnapshotSummary[];
  selectedBackupId: string | null;
  selectedSnapshotBundle: ProjectRegistryBundle | null;
  isLoadingBackups: boolean;
  isLoadingSnapshot: boolean;
  isCreatingBackup: boolean;
  isRollingBack: boolean;
  reconcileReport: ReconcileReport | null;
  isRunningReconcile: boolean;
  errorMessage: string | null;
  isSnapshotReadOnly: boolean;
  onRefreshBackups: () => void;
  onSelectBackup: (backupId: string) => void;
  onCreateBackup: (label: string) => void | Promise<void>;
  onConfirmRollback: (backupId: string) => void | Promise<void>;
  onPreviewReconcile: () => void;
  onApplyReconcile: (pruneMissing: boolean) => void;
}

const CATEGORY_LABELS: Record<CollectionCategory, string> = {
  pages: 'Pages',
  components: 'Components',
  functionalities: 'Functionalities',
  stylesheets: 'Stylesheets',
  assets: 'Assets',
};

const DIFF_SYMBOL: Record<RecordDiffKind, string> = {
  added: '+',
  removed: '-',
  modified: '~',
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatSnapshotTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || 'Unknown time';
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
  );
}

function sortBackupsNewestFirst(
  backups: BackupSnapshotSummary[]
): BackupSnapshotSummary[] {
  return [...backups].sort((a, b) => {
    const aMs = Date.parse(a.createdAt);
    const bMs = Date.parse(b.createdAt);
    const aValid = !Number.isNaN(aMs);
    const bValid = !Number.isNaN(bMs);
    if (aValid && bValid && bMs !== aMs) {
      return bMs - aMs;
    }
    return b.id.localeCompare(a.id);
  });
}

export function BackupRollbackView({
  projectId,
  currentBundle,
  backups,
  selectedBackupId,
  selectedSnapshotBundle,
  isLoadingBackups,
  isLoadingSnapshot,
  isCreatingBackup,
  isRollingBack,
  reconcileReport,
  isRunningReconcile,
  errorMessage,
  isSnapshotReadOnly,
  onRefreshBackups,
  onSelectBackup,
  onCreateBackup,
  onConfirmRollback,
  onPreviewReconcile,
  onApplyReconcile,
}: BackupRollbackViewProps) {
  const [backupLabel, setBackupLabel] = useState('');
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [pruneMissing, setPruneMissing] = useState(false);

  const sortedBackups = useMemo(() => sortBackupsNewestFirst(backups), [backups]);

  const selectedBackup = useMemo(
    () => sortedBackups.find((item) => item.id === selectedBackupId) ?? null,
    [sortedBackups, selectedBackupId]
  );

  const diffSummary = useMemo(() => {
    if (!currentBundle || !selectedSnapshotBundle) return null;
    return computeRegistryDiff(currentBundle, selectedSnapshotBundle);
  }, [currentBundle, selectedSnapshotBundle]);

  useEffect(() => {
    setConfirmModalOpen(false);
  }, [selectedBackupId, isSnapshotReadOnly, projectId]);

  useEffect(() => {
    if (!confirmModalOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isRollingBack) {
        setConfirmModalOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmModalOpen, isRollingBack]);

  async function handleCreateSubmit(event: FormEvent) {
    event.preventDefault();
    if (!projectId || isSnapshotReadOnly || isCreatingBackup || isRollingBack) {
      return;
    }
    await Promise.resolve(onCreateBackup(backupLabel.trim()));
    setBackupLabel('');
  }

  async function handleExecuteRollback() {
    if (!selectedBackup || isSnapshotReadOnly || isRollingBack) return;
    try {
      await Promise.resolve(onConfirmRollback(selectedBackup.id));
    } finally {
      setConfirmModalOpen(false);
    }
  }

  const canRestore =
    Boolean(projectId) &&
    Boolean(selectedBackup) &&
    Boolean(selectedBackup?.isComplete) &&
    Boolean(diffSummary) &&
    !isSnapshotReadOnly &&
    !isLoadingSnapshot &&
    !isRollingBack;

  const brokenImports = reconcileReport?.broken_imports ?? [];
  const circularDeps = reconcileReport?.circular_dependencies ?? [];
  const missingHeaders = reconcileReport?.missing_headers ?? [];
  const unusedClasses = reconcileReport?.css_analysis?.potentially_unused_classes ?? [];

  return (
    <div className="ag-subview" aria-label="Backups, Rollback and Reconciliation">
      <header className="ag-subview-header">
        <div className="ag-subview-title-block">
          <h1 className="ag-heading">Backups, Rollback &amp; Scanner Reconciliation</h1>
          <p className="ag-muted-line">
            Inspect atomic registry snapshots, preview pre-rollback diffs, and run read-only or
            committed source reconciliation.
          </p>
        </div>

        <form className="ag-backup-create-form" onSubmit={handleCreateSubmit}>
          <input
            type="text"
            className="ag-input"
            value={backupLabel}
            onChange={(event) => setBackupLabel(event.target.value)}
            placeholder="Backup label (e.g. pre-refactor)"
            aria-label="Backup snapshot label"
            disabled={!projectId || isSnapshotReadOnly || isCreatingBackup || isRollingBack}
          />
          <button
            type="submit"
            className="ag-btn ag-btn-primary"
            disabled={!projectId || isSnapshotReadOnly || isCreatingBackup || isRollingBack}
            title={
              isSnapshotReadOnly
                ? 'Disabled while inspecting an imported read-only snapshot'
                : 'Create a named snapshot via transaction_manager.py backup'
            }
          >
            {isCreatingBackup ? 'Creating…' : 'Create Backup'}
          </button>
        </form>
      </header>

      {isSnapshotReadOnly ? (
        <div className="ag-banner-warn" role="status">
          Read-only Imported Snapshot mode active — creating backups, rolling back, and applying
          reconciliation are disabled.
        </div>
      ) : null}

      {errorMessage ? (
        <div className="ag-banner-error" role="alert">
          {errorMessage}
        </div>
      ) : null}

      {!projectId ? (
        <div className="ag-subview-empty">
          <p className="ag-prose">Select a registered project to manage snapshots and reconcile.</p>
        </div>
      ) : (
        <div className="ag-subview-scroll">
          <section className="ag-backup-split" aria-label="Snapshot manager and pre-rollback diff">
            <div className="ag-backup-list-pane">
              <div className="ag-pane-header">
                <div className="ag-status-header">
                  <h2 className="ag-panel-title">Snapshots</h2>
                  <span className="ag-inspector-badge tabular-nums">{sortedBackups.length}</span>
                </div>
                <button
                  type="button"
                  className="ag-btn ag-lens-action-btn"
                  onClick={onRefreshBackups}
                  disabled={isLoadingBackups || isRollingBack}
                >
                  {isLoadingBackups ? 'Loading…' : 'Refresh'}
                </button>
              </div>

              {isLoadingBackups && sortedBackups.length === 0 ? (
                <p className="ag-lens-empty-note">Loading backup snapshots…</p>
              ) : sortedBackups.length === 0 ? (
                <p className="ag-lens-empty-note">
                  No backup snapshots found for this project yet.
                </p>
              ) : (
                <ul className="ag-backup-list" aria-label="Available backup snapshots">
                  {sortedBackups.map((backup) => {
                    const isSelected = backup.id === selectedBackupId;
                    return (
                      <li key={backup.id}>
                        <button
                          type="button"
                          className="ag-backup-row"
                          data-active={isSelected ? 'true' : undefined}
                          aria-pressed={isSelected}
                          onClick={() => onSelectBackup(backup.id)}
                        >
                          <div className="ag-backup-row-top">
                            <code className="ag-inspector-mono">{backup.id}</code>
                            <div className="ag-backup-row-badges">
                              {backup.label ? (
                                <span className="ag-inspector-badge">{backup.label}</span>
                              ) : null}
                              {!backup.isComplete ? (
                                <span
                                  className="ag-status-badge"
                                  data-status="stale"
                                  title="Snapshot is missing one or more canonical JSON files"
                                >
                                  incomplete
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <div className="ag-backup-row-meta tabular-nums">
                            <span>{formatSnapshotTimestamp(backup.createdAt)}</span>
                            <span>{backup.filesPresent.length} files</span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="ag-backup-diff-pane">
              <div className="ag-pane-header">
                <div className="ag-status-header">
                  <h2 className="ag-panel-title">Pre-Rollback Diff Preview</h2>
                  {selectedBackup ? (
                    <code className="ag-id-chip">{selectedBackup.id}</code>
                  ) : null}
                </div>

                <button
                  type="button"
                  className="ag-btn ag-btn-danger"
                  disabled={!canRestore}
                  onClick={() => setConfirmModalOpen(true)}
                  title={
                    isSnapshotReadOnly
                      ? 'Disabled in read-only Imported Snapshot mode'
                      : !selectedBackup?.isComplete
                        ? 'Cannot restore an incomplete backup snapshot'
                        : 'Review confirmation modal before restoring snapshot'
                  }
                >
                  {isRollingBack ? 'Restoring…' : 'Restore Snapshot…'}
                </button>
              </div>

              {!selectedBackup ? (
                <p className="ag-lens-empty-note">
                  Select a snapshot on the left to inspect exact changes relative to the current
                  canonical registries.
                </p>
              ) : !selectedBackup.isComplete ? (
                <div className="ag-banner-warn" role="status">
                  Snapshot <code className="ag-inline-code">{selectedBackup.id}</code> is marked
                  incomplete ({selectedBackup.filesPresent.length} files present). Rollback is
                  blocked to prevent partial registry state.
                </div>
              ) : isLoadingSnapshot ? (
                <p className="ag-lens-empty-note">Loading snapshot bundle and computing diff…</p>
              ) : !diffSummary ? (
                <p className="ag-lens-empty-note">
                  Snapshot bundle unavailable for diff comparison.
                </p>
              ) : (
                <div className="ag-diff-body">
                  <dl className="ag-diff-summary-bar tabular-nums" aria-label="Diff totals">
                    <div className="ag-diff-stat">
                      <dt>Total Changes</dt>
                      <dd>{diffSummary.totalChanges}</dd>
                    </div>
                    <div className="ag-diff-stat">
                      <dt>Added</dt>
                      <dd style={{ color: 'var(--status-valid)' }}>+{diffSummary.totalAdded}</dd>
                    </div>
                    <div className="ag-diff-stat">
                      <dt>Removed</dt>
                      <dd style={{ color: 'var(--status-missing)' }}>-{diffSummary.totalRemoved}</dd>
                    </div>
                    <div className="ag-diff-stat">
                      <dt>Modified</dt>
                      <dd style={{ color: 'var(--status-stale)' }}>~{diffSummary.totalModified}</dd>
                    </div>
                  </dl>

                  {diffSummary.projectInfoChangedFields.length > 0 ? (
                    <div className="ag-diff-project-info">
                      <span className="ag-inspector-group-label">
                        project_info changed fields
                      </span>
                      <div className="ag-token-list">
                        {diffSummary.projectInfoChangedFields.map((field) => (
                          <code key={field} className="ag-inspector-token">
                            {field}
                          </code>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {diffSummary.totalChanges === 0 ? (
                    <p className="ag-lens-empty-note">
                      Snapshot matches the current canonical registries (0 differences).
                    </p>
                  ) : (
                    <div className="ag-diff-categories">
                      {diffSummary.categories.map((cat) => {
                        const catTotal = cat.added + cat.removed + cat.modified;
                        if (catTotal === 0) {
                          return (
                            <div key={cat.category} className="ag-diff-cat-empty">
                              <span>{CATEGORY_LABELS[cat.category]}</span>
                              <span className="ag-muted-inline tabular-nums">0 changes</span>
                            </div>
                          );
                        }

                        return (
                          <details
                            key={cat.category}
                            className="ag-diff-category"
                            open={cat.entries.length <= 15}
                          >
                            <summary className="ag-diff-cat-summary">
                              <span>{CATEGORY_LABELS[cat.category]}</span>
                              <span className="ag-diff-cat-counts tabular-nums">
                                <span style={{ color: 'var(--status-valid)' }}>+{cat.added}</span>
                                <span style={{ color: 'var(--status-missing)' }}>
                                  -{cat.removed}
                                </span>
                                <span style={{ color: 'var(--status-stale)' }}>~{cat.modified}</span>
                              </span>
                            </summary>

                            <ul className="ag-diff-entry-list">
                              {cat.entries.map((entry) => (
                                <li
                                  key={`${entry.category}-${entry.id}`}
                                  className="ag-diff-entry"
                                >
                                  <span
                                    className="ag-diff-kind"
                                    data-kind={entry.kind}
                                    aria-label={entry.kind}
                                  >
                                    {DIFF_SYMBOL[entry.kind]}
                                  </span>
                                  <div className="ag-diff-entry-main">
                                    <span className="ag-diff-entry-name">
                                      {entry.name && entry.name !== entry.id
                                        ? `${entry.name} (${entry.id})`
                                        : entry.id}
                                    </span>
                                    {entry.changedFields.length > 0 ? (
                                      <code className="ag-diff-entry-fields">
                                        {entry.changedFields.join(', ')}
                                      </code>
                                    ) : null}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </details>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          <section className="ag-reconcile-panel" aria-label="Scanner Reconciliation">
            <div className="ag-pane-header">
              <div className="ag-status-header">
                <h2 className="ag-panel-title">Scanner Reconciliation</h2>
                {reconcileReport ? (
                  <span
                    className="ag-status-badge"
                    data-status={reconcileReport.committed ? 'valid' : 'stale'}
                  >
                    {reconcileReport.committed ? 'Committed' : 'Dry-Run Preview'}
                  </span>
                ) : null}
                {reconcileReport?.checkedAt ? (
                  <span className="ag-drawer-timestamp tabular-nums">
                    {formatSnapshotTimestamp(reconcileReport.checkedAt)}
                  </span>
                ) : null}
              </div>

              <div className="ag-reconcile-controls">
                <label className="ag-checkbox-label">
                  <input
                    type="checkbox"
                    checked={pruneMissing}
                    onChange={(event) => setPruneMissing(event.target.checked)}
                    disabled={isRunningReconcile || isSnapshotReadOnly}
                  />
                  <span>Prune missing records</span>
                </label>

                <button
                  type="button"
                  className="ag-btn"
                  onClick={onPreviewReconcile}
                  disabled={!projectId || isRunningReconcile}
                  title="Run read-only project_scanner.py --reconcile --dry-run --json"
                >
                  {isRunningReconcile ? 'Running…' : 'Preview Reconcile (Dry-Run)'}
                </button>

                <button
                  type="button"
                  className="ag-btn"
                  onClick={() => onApplyReconcile(pruneMissing)}
                  disabled={!projectId || isRunningReconcile || isSnapshotReadOnly}
                  title={
                    isSnapshotReadOnly
                      ? 'Disabled in read-only Imported Snapshot mode'
                      : 'Commit reconciliation updates with automatic pre-scan backup'
                  }
                >
                  {isRunningReconcile ? 'Applying…' : 'Apply Reconcile'}
                </button>
              </div>
            </div>

            {!reconcileReport ? (
              <p className="ag-lens-empty-note">
                Run <strong>Preview Reconcile (Dry-Run)</strong> to inspect file drift, broken
                imports, circular dependencies, missing doc headers, and unused CSS classes without
                modifying registries.
              </p>
            ) : (
              <div className="ag-reconcile-body">
                <dl className="ag-reconcile-metrics tabular-nums">
                  <div className="ag-reconcile-metric">
                    <dt>new_files</dt>
                    <dd>{reconcileReport.new_files.length}</dd>
                  </div>
                  <div className="ag-reconcile-metric">
                    <dt>modified_files</dt>
                    <dd>{reconcileReport.modified_files.length}</dd>
                  </div>
                  <div className="ag-reconcile-metric">
                    <dt>stale_records</dt>
                    <dd>{reconcileReport.stale_records.length}</dd>
                  </div>
                  <div className="ag-reconcile-metric">
                    <dt>broken_imports</dt>
                    <dd>{brokenImports.length}</dd>
                  </div>
                  <div className="ag-reconcile-metric">
                    <dt>circular_dependencies</dt>
                    <dd>{circularDeps.length}</dd>
                  </div>
                  <div className="ag-reconcile-metric">
                    <dt>missing_headers</dt>
                    <dd>{missingHeaders.length}</dd>
                  </div>
                  <div className="ag-reconcile-metric">
                    <dt>potentially_unused_classes</dt>
                    <dd>{unusedClasses.length}</dd>
                  </div>
                </dl>

                {brokenImports.length > 0 ||
                circularDeps.length > 0 ||
                missingHeaders.length > 0 ||
                unusedClasses.length > 0 ? (
                  <div className="ag-reconcile-details">
                    {brokenImports.length > 0 ? (
                      <details className="ag-diff-category">
                        <summary className="ag-diff-cat-summary">
                          <span>Broken Imports</span>
                          <span className="tabular-nums">{brokenImports.length}</span>
                        </summary>
                        <ul className="ag-diff-entry-list">
                          {brokenImports.map((item, idx) => (
                            <li key={`${item.file}-${item.specifier}-${idx}`} className="ag-diff-entry">
                              <code className="ag-inspector-mono">{item.file}</code>
                              <span className="ag-muted-inline">→ {item.specifier}</span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}

                    {circularDeps.length > 0 ? (
                      <details className="ag-diff-category">
                        <summary className="ag-diff-cat-summary">
                          <span>Circular Dependencies</span>
                          <span className="tabular-nums">{circularDeps.length}</span>
                        </summary>
                        <ul className="ag-diff-entry-list">
                          {circularDeps.map((cycle, idx) => (
                            <li key={`cycle-${idx}`} className="ag-diff-entry">
                              <code className="ag-inspector-mono">{cycle.join(' → ')}</code>
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}

                    {missingHeaders.length > 0 ? (
                      <details className="ag-diff-category">
                        <summary className="ag-diff-cat-summary">
                          <span>Missing Headers</span>
                          <span className="tabular-nums">{missingHeaders.length}</span>
                        </summary>
                        <ul className="ag-diff-entry-list">
                          {missingHeaders.map((filePath) => (
                            <li key={filePath} className="ag-diff-entry">
                              <code className="ag-inspector-mono">{filePath}</code>
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}

                    {unusedClasses.length > 0 ? (
                      <details className="ag-diff-category">
                        <summary className="ag-diff-cat-summary">
                          <span>Potentially Unused CSS Classes</span>
                          <span className="tabular-nums">{unusedClasses.length}</span>
                        </summary>
                        <div className="ag-reconcile-tokens">
                          {unusedClasses.map((cls) => (
                            <code key={cls} className="ag-inspector-token">
                              {cls}
                            </code>
                          ))}
                        </div>
                      </details>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}
          </section>
        </div>
      )}

      {confirmModalOpen && selectedBackup && diffSummary ? (
        <div
          className="ag-modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget && !isRollingBack) {
              setConfirmModalOpen(false);
            }
          }}
        >
          <div
            className="ag-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ag-rollback-modal-title"
          >
            <header className="ag-modal-header">
              <h2 id="ag-rollback-modal-title" className="ag-panel-title">
                Confirm Emergency Rollback
              </h2>
              <button
                type="button"
                className="ag-icon-btn"
                onClick={() => setConfirmModalOpen(false)}
                disabled={isRollingBack}
                aria-label="Close rollback confirmation dialog"
              >
                ×
              </button>
            </header>

            <div className="ag-modal-body">
              <p className="ag-prose">
                Restoring snapshot <code className="ag-inline-code">{selectedBackup.id}</code> will
                overwrite the active canonical JSON registries via{' '}
                <code className="ag-inline-code">transaction_manager.py rollback</code>.
              </p>

              <dl className="ag-diff-summary-bar tabular-nums">
                <div className="ag-diff-stat">
                  <dt>Total Changes</dt>
                  <dd>{diffSummary.totalChanges}</dd>
                </div>
                <div className="ag-diff-stat">
                  <dt>Added</dt>
                  <dd style={{ color: 'var(--status-valid)' }}>+{diffSummary.totalAdded}</dd>
                </div>
                <div className="ag-diff-stat">
                  <dt>Removed</dt>
                  <dd style={{ color: 'var(--status-missing)' }}>-{diffSummary.totalRemoved}</dd>
                </div>
                <div className="ag-diff-stat">
                  <dt>Modified</dt>
                  <dd style={{ color: 'var(--status-stale)' }}>~{diffSummary.totalModified}</dd>
                </div>
              </dl>

              {diffSummary.projectInfoChangedFields.length > 0 ? (
                <p className="ag-muted-line">
                  Includes <code className="ag-inline-code">project_info</code> fields:{' '}
                  {diffSummary.projectInfoChangedFields.join(', ')}.
                </p>
              ) : null}
            </div>

            <footer className="ag-modal-footer">
              <button
                type="button"
                className="ag-btn"
                onClick={() => setConfirmModalOpen(false)}
                disabled={isRollingBack}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ag-btn ag-btn-danger"
                onClick={handleExecuteRollback}
                disabled={isRollingBack}
              >
                {isRollingBack ? 'Rolling Back…' : 'Confirm Rollback'}
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </div>
  );
}
