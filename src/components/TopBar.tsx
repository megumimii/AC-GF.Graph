import { useState } from 'react';
import type { GraphStats, ProjectSummary } from '../types/registry';

interface TopBarProps {
  projects: ProjectSummary[];
  selectedProjectId: string | null;
  stats: GraphStats | null;
  isLoading: boolean;
  isShuttingDown: boolean;
  issueCountOverride?: number;
  hasErrors?: boolean;
  isValidating?: boolean;
  importedSnapshotName?: string | null;
  onExitSnapshot?: () => void;
  onSelectProject: (projectId: string) => void;
  onRefresh: () => void;
  onValidate?: () => void;
  onOpenIssuesQueue?: () => void;
  onConfirmShutdown: () => void;
}

export function TopBar({
  projects,
  selectedProjectId,
  stats,
  isLoading,
  isShuttingDown,
  issueCountOverride,
  hasErrors,
  isValidating = false,
  importedSnapshotName = null,
  onExitSnapshot,
  onSelectProject,
  onRefresh,
  onValidate,
  onOpenIssuesQueue,
  onConfirmShutdown,
}: TopBarProps) {
  const [confirmingExit, setConfirmingExit] = useState(false);

  const isSnapshotMode = Boolean(importedSnapshotName);
  const issueCount = issueCountOverride ?? stats?.issueCount ?? 0;
  const resolvedHasErrors = hasErrors ?? issueCount > 0;
  const issueStatus = resolvedHasErrors
    ? 'missing'
    : issueCount > 0
      ? 'stale'
      : 'valid';

  return (
    <header className="ag-topbar">
      <div className="ag-topbar-brand">
        <svg width="24" height="24" viewBox="0 0 28 28" aria-hidden="true">
          <line x1="8" y1="9" x2="20" y2="8" stroke="var(--border-strong)" strokeWidth="1.5" />
          <line x1="8" y1="9" x2="15" y2="20" stroke="var(--border-strong)" strokeWidth="1.5" />
          <line x1="20" y1="8" x2="15" y2="20" stroke="var(--border-strong)" strokeWidth="1.5" />
          <circle cx="8" cy="9" r="4" fill="var(--accent-purple)" />
          <circle cx="20" cy="8" r="3" fill="var(--text-primary)" />
          <circle cx="15" cy="20" r="3.5" fill="var(--accent-purple-strong)" />
        </svg>
        <span className="ag-brand-title">AG-CF.Graph</span>
      </div>

      <div className="ag-topbar-controls">
        {importedSnapshotName ? (
          <div className="ag-topbar-snapshot" role="status" aria-label="Read-Only Imported Snapshot">
            <span className="ag-status-badge" data-status="virtual">
              Read-Only
            </span>
            <span
              title={`Inspecting imported snapshot: ${importedSnapshotName}`}
              style={{
                maxWidth: '180px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {importedSnapshotName}
            </span>
            {onExitSnapshot ? (
              <button
                type="button"
                className="ag-btn ag-topbar-snapshot-exit"
                onClick={onExitSnapshot}
                disabled={isShuttingDown}
              >
                Exit Snapshot
              </button>
            ) : null}
          </div>
        ) : null}

        <label className="ag-select-wrap" aria-label="Active ProjectIntelligence project">
          <span className="ag-select-label">Project</span>
          <select
            className="ag-select"
            value={selectedProjectId ?? ''}
            disabled={projects.length === 0 || isShuttingDown || isSnapshotMode}
            onChange={(event) => onSelectProject(event.target.value)}
          >
            {projects.length === 0 ? (
              <option value="">No registered projects</option>
            ) : (
              projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name} ({project.id})
                </option>
              ))
            )}
          </select>
        </label>

        {stats ? (
          <div className="ag-telemetry-strip tabular-nums" aria-label="Graph telemetry counts">
            <span className="ag-telemetry-readout">
              <strong>{stats.nodeCount}</strong> nodes
            </span>
            <span className="ag-telemetry-sep" aria-hidden="true">/</span>
            <span className="ag-telemetry-readout">
              <strong>{stats.edgeCount}</strong> edges
            </span>
            <button
              type="button"
              className="ag-status-badge ag-status-badge-btn"
              data-status={issueStatus}
              onClick={() => onOpenIssuesQueue?.()}
              disabled={isShuttingDown || !onOpenIssuesQueue}
              title="Open Issues Queue in Telemetry Drawer"
            >
              {issueCount} {issueCount === 1 ? 'issue' : 'issues'}
            </button>
          </div>
        ) : null}

        <button
          type="button"
          className="ag-btn"
          onClick={() => onValidate?.()}
          disabled={
            !selectedProjectId ||
            isValidating ||
            isLoading ||
            isShuttingDown ||
            isSnapshotMode ||
            !onValidate
          }
          title={
            isSnapshotMode
              ? 'Disabled while inspecting an imported read-only snapshot'
              : 'Run read-only registry validation and source drift check'
          }
        >
          {isValidating ? 'Validating…' : 'Validate'}
        </button>

        <button
          type="button"
          className="ag-btn"
          onClick={onRefresh}
          disabled={isLoading || isShuttingDown || isSnapshotMode}
          title={
            isSnapshotMode
              ? 'Disabled while inspecting an imported read-only snapshot'
              : 'Reload canonical ProjectIntelligence registries'
          }
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M13.5 8a5.5 5.5 0 1 1-1.45-3.72M13.5 2.5v2.75h-2.75"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {isLoading ? 'Syncing' : 'Refresh'}
        </button>

        {confirmingExit ? (
          <div className="ag-shutdown-confirm" role="group" aria-label="Confirm server shutdown">
            <button
              type="button"
              className="ag-btn ag-btn-danger"
              disabled={isShuttingDown}
              onClick={() => {
                setConfirmingExit(false);
                onConfirmShutdown();
              }}
            >
              {isShuttingDown ? 'Stopping…' : 'Confirm Exit'}
            </button>
            <button
              type="button"
              className="ag-btn"
              disabled={isShuttingDown}
              onClick={() => setConfirmingExit(false)}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="ag-btn"
            disabled={isShuttingDown}
            onClick={() => setConfirmingExit(true)}
            title="Stop the local AG-CF.Graph Vite server"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M8 2.25v5.25M4.65 4.2a5.25 5.25 0 1 0 6.7 0"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
            {isShuttingDown ? 'Stopping…' : 'Shutdown'}
          </button>
        )}
      </div>
    </header>
  );
}
