import { HEALTH_STATUS_HEX, type HealthCounts } from '../lib/healthOverlay';
import type { GraphLensMode } from '../types/telemetry';

export interface LensBarProps {
  lensMode: GraphLensMode;
  onChangeLens: (mode: GraphLensMode) => void;
  healthCounts: HealthCounts | null;
  isValidating: boolean;
  isScanning: boolean;
  isValidationStale: boolean;
  onValidate: () => void;
  onIncrementalScan: () => void;
  onOpenIssuesQueue: () => void;
}

const LENS_OPTIONS: ReadonlyArray<{
  id: GraphLensMode;
  label: string;
  title: string;
}> = [
  {
    id: 'architecture',
    label: 'Architecture',
    title: 'Standard circular-node architecture graph',
  },
  {
    id: 'blast-radius',
    label: 'Blast Radius',
    title: 'Trace direct and transitive dependency impact around a node',
  },
  {
    id: 'css-cascade',
    label: 'CSS Cascade',
    title: 'Inspect stylesheet tokens, selectors, and override risks',
  },
  {
    id: 'health',
    label: 'Health',
    title: 'Highlight validation errors, source drift, and orphan nodes',
  },
];

const HEALTH_LEGEND: ReadonlyArray<{
  key: 'missing' | 'stale' | 'orphan' | 'valid';
  label: string;
  color: string;
}> = [
  { key: 'missing', label: 'missing', color: HEALTH_STATUS_HEX.missing },
  { key: 'stale', label: 'stale', color: HEALTH_STATUS_HEX.stale },
  { key: 'orphan', label: 'orphan', color: HEALTH_STATUS_HEX.orphan },
  { key: 'valid', label: 'valid', color: HEALTH_STATUS_HEX.valid },
];

function formatIssueSummary(counts: HealthCounts): string {
  const parts: string[] = [];
  if (counts.errors > 0) {
    parts.push(`${counts.errors} ${counts.errors === 1 ? 'error' : 'errors'}`);
  }
  if (counts.warnings > 0) {
    parts.push(`${counts.warnings} ${counts.warnings === 1 ? 'warning' : 'warnings'}`);
  } else if (counts.unregistered > 0) {
    parts.push(`${counts.unregistered} unregistered`);
  }
  return parts.join(' · ');
}

export function LensBar({
  lensMode,
  onChangeLens,
  healthCounts,
  isValidating,
  isScanning,
  isValidationStale,
  onValidate,
  onIncrementalScan,
  onOpenIssuesQueue,
}: LensBarProps) {
  const hasAttentionIssues =
    healthCounts !== null &&
    (healthCounts.errors > 0 || healthCounts.warnings > 0 || healthCounts.unregistered > 0);

  return (
    <div className="ag-lens-bar" role="region" aria-label="Diagnostic lenses">
      <div className="ag-seg-group" role="group" aria-label="Graph diagnostic lenses">
        {LENS_OPTIONS.map((option) => {
          const active = lensMode === option.id;
          return (
            <button
              key={option.id}
              type="button"
              className="ag-seg-btn"
              data-active={active ? 'true' : undefined}
              aria-pressed={active}
              title={option.title}
              onClick={() => onChangeLens(option.id)}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <div className="ag-lens-bar-meta">
        {lensMode === 'health' ? (
          <>
            <div className="ag-lens-legend" aria-label="Node health legend">
              {HEALTH_LEGEND.map((item) => (
                <span key={item.key} className="ag-lens-legend-pill tabular-nums">
                  <span
                    className="ag-dot"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  <span>{healthCounts ? healthCounts[item.key] : 0}</span>
                  <span className="ag-lens-legend-label">{item.label}</span>
                </span>
              ))}
            </div>

            {isValidationStale ? (
              <span
                className="ag-inspector-token ag-inspector-token-warn"
                title="Registry changed since last validation run"
              >
                Stale
              </span>
            ) : null}

            <div className="ag-lens-actions">
              <button
                type="button"
                className="ag-btn ag-lens-action-btn"
                onClick={onValidate}
                disabled={isValidating || isScanning}
                title="Run read-only registry validation (registry_validator.py --json)"
              >
                {isValidating ? 'Validating…' : 'Validate'}
              </button>
              <button
                type="button"
                className="ag-btn ag-lens-action-btn"
                onClick={onIncrementalScan}
                disabled={isScanning || isValidating}
                title="Commit incremental source scan (project_scanner.py --incremental)"
              >
                {isScanning ? 'Syncing…' : 'Sync Incremental'}
              </button>
            </div>
          </>
        ) : (
          <div className="ag-lens-actions">
            {isValidationStale ? (
              <span
                className="ag-inspector-token ag-inspector-token-warn"
                title="Registry changed since last validation run"
              >
                Stale
              </span>
            ) : null}
            {hasAttentionIssues && healthCounts ? (
              <button
                type="button"
                className="ag-lens-issue-pill tabular-nums"
                onClick={onOpenIssuesQueue}
                title="Open Issues Queue in bottom Telemetry Drawer"
              >
                <span
                  className="ag-dot"
                  style={{
                    backgroundColor:
                      healthCounts.errors > 0
                        ? HEALTH_STATUS_HEX.missing
                        : HEALTH_STATUS_HEX.stale,
                  }}
                  aria-hidden="true"
                />
                <span>{formatIssueSummary(healthCounts)}</span>
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
