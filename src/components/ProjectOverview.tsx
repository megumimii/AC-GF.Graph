import { useState } from 'react';
import type { NodeCategory, NormalizedGraph, ProjectSummary } from '../types/registry';

interface ProjectOverviewProps {
  projects: ProjectSummary[];
  selectedSummary: ProjectSummary | null;
  graph: NormalizedGraph | null;
  piRoot: string | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

const CATEGORY_META: Array<{ key: NodeCategory; label: string; colorVar: string }> = [
  { key: 'pages', label: 'Pages', colorVar: 'var(--node-pages)' },
  { key: 'components', label: 'Components', colorVar: 'var(--node-components)' },
  { key: 'functionalities', label: 'Functionalities', colorVar: 'var(--node-functionalities)' },
  { key: 'stylesheets', label: 'Stylesheets', colorVar: 'var(--node-stylesheets)' },
  { key: 'assets', label: 'Assets', colorVar: 'var(--node-assets)' },
  { key: 'external', label: 'External', colorVar: 'var(--node-external)' },
];

const REGISTER_CMD =
  'python "~/.gemini/config/skills/ProjectIntelligence/scripts/registry_manager.py" create-project my-app --root-path "C:/path/to/repo" --name "My App" --description "Project summary" --scan';

function formatTimestamp(value: string): string {
  if (!value) return 'Unknown update time';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function ProjectOverview({
  projects,
  selectedSummary,
  graph,
  piRoot,
  isLoading,
  error,
  onRetry,
}: ProjectOverviewProps) {
  const [copiedCmd, setCopiedCmd] = useState(false);

  async function handleCopyCommand() {
    try {
      await navigator.clipboard.writeText(REGISTER_CMD);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      setCopiedCmd(false);
    }
  }

  if (error) {
    return (
      <section className="ag-workspace">
        <div className="ag-panel ag-status-panel" role="alert">
          <div className="ag-status-header">
            <span className="ag-dot-lg" style={{ backgroundColor: 'var(--status-missing)' }} />
            <h1 className="ag-heading">Registry Bridge Error</h1>
          </div>
          <p className="ag-prose">{error}</p>
          <div className="ag-actions-row">
            <button type="button" className="ag-btn" onClick={onRetry}>
              Retry Connection
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (isLoading && !graph && projects.length === 0) {
    return (
      <section className="ag-workspace" aria-busy="true" aria-label="Loading registries">
        <div className="ag-skeleton-card" />
        <div className="ag-overview-grid">
          <div className="ag-skeleton-panel" />
          <div className="ag-skeleton-panel" />
        </div>
      </section>
    );
  }

  if (projects.length === 0) {
    return (
      <section className="ag-workspace ag-workspace-centered">
        <article className="ag-card-primary ag-empty-card">
          <div className="ag-empty-header">
            <span className="ag-empty-orb" aria-hidden="true">
              <span className="ag-empty-orb-core" />
            </span>
            <div>
              <h1 className="ag-heading">No Registered Projects Yet</h1>
              <p className="ag-muted-line">
                {piRoot ? (
                  <>
                    Watching <code className="ag-inline-code">{piRoot}/Project</code>
                  </>
                ) : (
                  'Canonical ProjectIntelligence/Project directory is empty'
                )}
              </p>
            </div>
          </div>

          <p className="ag-prose">
            Register any codebase with <code className="ag-inline-code">registry_manager.py create-project</code>{' '}
            to generate its 6 canonical JSON files, then refresh this workbench.
          </p>

          <pre className="ag-code-block">
            <code>{REGISTER_CMD}</code>
          </pre>

          <div className="ag-actions-row">
            <button type="button" className="ag-btn ag-btn-primary" onClick={handleCopyCommand}>
              {copiedCmd ? 'Command Copied' : 'Copy Command'}
            </button>
            <button type="button" className="ag-btn" onClick={onRetry}>
              Check Again
            </button>
          </div>
        </article>
      </section>
    );
  }

  if (!graph || !selectedSummary) {
    return (
      <section className="ag-workspace" aria-busy="true">
        <div className="ag-skeleton-card" />
      </section>
    );
  }

  const { projectInfo, stats, issues } = graph;
  const maxCategoryCount = Math.max(
    1,
    ...CATEGORY_META.map((item) => stats.byCategory[item.key] ?? 0)
  );
  const techTags = [...projectInfo.languages, ...projectInfo.frameworks].filter(Boolean);

  return (
    <section className="ag-workspace">
      <article className="ag-card-primary">
        <div className="ag-summary-top">
          <div className="ag-summary-title-block">
            <div className="ag-summary-title-row">
              <h1 className="ag-heading">{projectInfo.name}</h1>
              <code className="ag-id-chip">{projectInfo.id}</code>
            </div>
            <p className="ag-prose">
              {projectInfo.description || 'No project architectural description recorded yet.'}
            </p>
          </div>

          <dl className="ag-summary-metrics tabular-nums">
            <div className="ag-metric-cell">
              <dt>Nodes</dt>
              <dd>{stats.nodeCount}</dd>
            </div>
            <div className="ag-metric-cell">
              <dt>Edges</dt>
              <dd>{stats.edgeCount}</dd>
            </div>
            <div className="ag-metric-cell">
              <dt>Issues</dt>
              <dd
                style={{
                  color:
                    stats.issueCount > 0 ? 'var(--status-missing)' : 'var(--status-valid)',
                }}
              >
                {stats.issueCount}
              </dd>
            </div>
          </dl>
        </div>

        <div className="ag-summary-meta">
          <div className="ag-meta-item">
            <span className="ag-meta-label">Root</span>
            <code className="ag-inline-code">{projectInfo.root_path || 'Unspecified'}</code>
          </div>
          <div className="ag-meta-item">
            <span className="ag-meta-label">Updated</span>
            <span className="ag-meta-value tabular-nums">
              {formatTimestamp(projectInfo.updated_at)}
            </span>
          </div>
          {techTags.length > 0 ? (
            <div className="ag-tag-list" aria-label="Languages and frameworks">
              {techTags.map((tag) => (
                <span key={tag} className="ag-tag">
                  {tag}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </article>

      <div className="ag-overview-grid">
        <section className="ag-panel" aria-labelledby="category-breakdown-heading">
          <div className="ag-panel-header">
            <h2 id="category-breakdown-heading" className="ag-panel-title">
              Registry Node Breakdown
            </h2>
            <span className="ag-panel-meta tabular-nums">{stats.nodeCount} total</span>
          </div>

          <ul className="ag-category-list">
            {CATEGORY_META.map((cat) => {
              const count = stats.byCategory[cat.key] ?? 0;
              const widthPct = count === 0 ? 0 : Math.max(4, Math.round((count / maxCategoryCount) * 100));
              return (
                <li key={cat.key} className="ag-category-row">
                  <div className="ag-category-label">
                    <span
                      className="ag-node-circle"
                      style={{ backgroundColor: cat.colorVar }}
                      aria-hidden="true"
                    />
                    <span>{cat.label}</span>
                  </div>
                  <div className="ag-category-bar-track" aria-hidden="true">
                    <div
                      className="ag-category-bar-fill"
                      style={{ width: `${widthPct}%`, backgroundColor: cat.colorVar }}
                    />
                  </div>
                  <span className="ag-category-count tabular-nums">{count}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="ag-panel" aria-labelledby="diagnostics-heading">
          <div className="ag-panel-header">
            <h2 id="diagnostics-heading" className="ag-panel-title">
              Canonical Health &amp; Diagnostics
            </h2>
            <div className="ag-diag-counters tabular-nums">
              <span>{stats.missingFileCount} missing</span>
              <span>{stats.brokenRefCount} broken refs</span>
            </div>
          </div>

          {issues.length === 0 ? (
            <div className="ag-clean-health">
              <span
                className="ag-node-circle"
                style={{ backgroundColor: 'var(--status-valid)' }}
                aria-hidden="true"
              />
              <span>
                All {stats.nodeCount} nodes and {stats.edgeCount} deduplicated edges resolved cleanly.
              </span>
            </div>
          ) : (
            <ul className="ag-diag-list">
              {issues.map((issue, index) => (
                <li
                  key={`${issue.type}-${issue.recordId}-${issue.targetId ?? index}`}
                  className="ag-diag-item"
                >
                  <span
                    className="ag-diag-badge"
                    data-type={issue.type}
                  >
                    {issue.type === 'missing_file' ? 'missing' : 'broken ref'}
                  </span>
                  <span className="ag-diag-record">{issue.recordId}</span>
                  <span className="ag-diag-msg">{issue.message}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}
