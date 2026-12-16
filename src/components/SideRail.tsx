export type WorkbenchView = 'graph' | 'overview';

export interface SideRailProps {
  activeView: WorkbenchView;
  inspectorOpen: boolean;
  disabled?: boolean;
  onChangeView: (view: WorkbenchView) => void;
  onToggleInspector: () => void;
}

export function SideRail({
  activeView,
  inspectorOpen,
  disabled = false,
  onChangeView,
  onToggleInspector,
}: SideRailProps) {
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
    </nav>
  );
}
