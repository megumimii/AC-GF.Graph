import type { TelemetryTab } from './TelemetryDrawer';

export type WorkbenchView = 'graph' | 'overview' | 'backups' | 'portability';

export interface SideRailProps {
  activeView: WorkbenchView;
  inspectorOpen: boolean;
  telemetryOpen?: boolean;
  telemetryTab?: TelemetryTab;
  issueCount?: number;
  hasErrors?: boolean;
  hasUnreadOperations?: boolean;
  disabled?: boolean;
  onChangeView: (view: WorkbenchView) => void;
  onToggleInspector: () => void;
  onToggleTelemetry?: (tab: TelemetryTab) => void;
}

export function SideRail({
  activeView,
  inspectorOpen,
  telemetryOpen = false,
  telemetryTab = 'issues',
  issueCount = 0,
  hasErrors = false,
  hasUnreadOperations = false,
  disabled = false,
  onChangeView,
  onToggleInspector,
  onToggleTelemetry,
}: SideRailProps) {
  const issuesActive = telemetryOpen && telemetryTab === 'issues';
  const operationsActive = telemetryOpen && telemetryTab === 'operations';

  return (
    <nav className="ag-siderail" aria-label="Workbench Views">
      <div className="ag-siderail-group">
        <button
          type="button"
          className="ag-rail-btn"
          data-active={activeView === 'graph'}
          aria-pressed={activeView === 'graph'}
          aria-label="Graph View"
          title="Graph View"
          disabled={disabled}
          onClick={() => onChangeView('graph')}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <line x1="5.5" y1="6.5" x2="14.5" y2="5.5" stroke="currentColor" strokeWidth="1.4" />
            <line x1="5.5" y1="6.5" x2="10.5" y2="14.5" stroke="currentColor" strokeWidth="1.4" />
            <line x1="14.5" y1="5.5" x2="10.5" y2="14.5" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="5.5" cy="6.5" r="2.25" fill="currentColor" />
            <circle cx="14.5" cy="5.5" r="2" fill="currentColor" />
            <circle cx="10.5" cy="14.5" r="2.25" fill="currentColor" />
          </svg>
        </button>

        <button
          type="button"
          className="ag-rail-btn"
          data-active={activeView === 'overview'}
          aria-pressed={activeView === 'overview'}
          aria-label="Overview Telemetry"
          title="Overview Telemetry"
          disabled={disabled}
          onClick={() => onChangeView('overview')}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <rect x="3" y="3" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
            <rect x="11" y="3" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
            <rect x="3" y="11" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
            <rect x="11" y="11" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        </button>

        <button
          type="button"
          className="ag-rail-btn"
          data-active={activeView === 'backups'}
          aria-pressed={activeView === 'backups'}
          aria-label="Backups & Rollback"
          title="Backups & Rollback"
          disabled={disabled}
          onClick={() => onChangeView('backups')}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M4.25 8.5A6.25 6.25 0 1 1 5.6 14"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            <path
              d="M3.25 5.25v3.5h3.5"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M10 6.75v3.5l2.25 1.5"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        <button
          type="button"
          className="ag-rail-btn"
          data-active={activeView === 'portability'}
          aria-pressed={activeView === 'portability'}
          aria-label="Import / Export"
          title="Import / Export (.md / .txt)"
          onClick={() => onChangeView('portability')}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M6.5 14V4.5m0 0L3.75 7.25M6.5 4.5l2.75 2.75"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M13.5 6v9.5m0 0l-2.75-2.75m2.75 2.75l2.75-2.75"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>

      <div className="ag-siderail-divider" aria-hidden="true" />

      <div className="ag-siderail-group">
        <button
          type="button"
          className="ag-rail-btn ag-rail-btn-inspector"
          data-open={inspectorOpen}
          aria-pressed={inspectorOpen}
          aria-label={inspectorOpen ? 'Hide Node Inspector' : 'Show Node Inspector'}
          title={inspectorOpen ? 'Hide Node Inspector' : 'Show Node Inspector'}
          disabled={disabled}
          onClick={onToggleInspector}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <rect x="2.75" y="3.5" width="14.5" height="13" rx="2" stroke="currentColor" strokeWidth="1.4" />
            <line x1="12" y1="3.5" x2="12" y2="16.5" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        </button>
      </div>

      <div className="ag-siderail-group ag-siderail-bottom">
        <div className="ag-siderail-divider" aria-hidden="true" />

        <button
          type="button"
          className="ag-rail-btn"
          data-active={issuesActive}
          aria-pressed={issuesActive}
          aria-label="Issues Queue"
          title={issueCount > 0 ? `Issues Queue (${issueCount})` : 'Issues Queue'}
          disabled={disabled || !onToggleTelemetry}
          onClick={() => onToggleTelemetry?.('issues')}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle cx="10" cy="10" r="6.75" stroke="currentColor" strokeWidth="1.4" />
            <path d="M10 6.5v4.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="10" cy="13.5" r="0.9" fill="currentColor" />
          </svg>
          {issueCount > 0 ? (
            <span
              className="ag-rail-badge tabular-nums"
              data-severity={hasErrors ? 'error' : 'warn'}
              aria-hidden="true"
            >
              {issueCount > 99 ? '99+' : issueCount}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          className="ag-rail-btn"
          data-active={operationsActive}
          aria-pressed={operationsActive}
          aria-label="Operations Log"
          title={hasUnreadOperations ? 'Operations Log (new activity)' : 'Operations Log'}
          disabled={!onToggleTelemetry}
          onClick={() => onToggleTelemetry?.('operations')}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle cx="4" cy="5.75" r="1" fill="currentColor" />
            <circle cx="4" cy="10" r="1" fill="currentColor" />
            <circle cx="4" cy="14.25" r="1" fill="currentColor" />
            <path
              d="M7 5.75h9M7 10h9M7 14.25h6.5"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
          {hasUnreadOperations ? (
            <span className="ag-rail-live-dot" aria-hidden="true" />
          ) : null}
        </button>
      </div>
    </nav>
  );
}
