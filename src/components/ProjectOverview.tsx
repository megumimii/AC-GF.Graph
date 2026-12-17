import { useState, type CSSProperties } from 'react';
import overviewHeaderBg from '../assets/overview-header-bg.jpg';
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
      <section className="ag-workspace ag-workspace-padded">
        <div className="ag-status-block" role="alert">
          <div className="ag-status-header">
            <span className="ag-status-badge" data-status="missing">
              Error
            </span>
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
      <section className="ag-workspace ag-overview-page" aria-busy="true" aria-label="Loading registries">
        <div className="ag-skeleton-hero" />
        <div className="ag-overview-split">
          <div className="ag-skeleton-pane" />
          <div className="ag-skeleton-pane" />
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
      <section className="ag-workspace ag-overview-page" aria-busy="true">
        <div className="ag-skeleton-hero" />
      </section>
    );
  }

  const { projectInfo, stats, issues } = graph;
  const maxCategoryCount = Math.max(
    1,
    ...CATEGORY_META.map((item) => stats.byCategory[item.key] ?? 0)
  );
  const techTags = [...projectInfo.languages, ...projectInfo.frameworks].filter(Boolean);
  const heroStyle: CSSProperties = {
    backgroundImage: `linear-gradient(90deg, var(--bg-rail) 0%, var(--bg-rail) 34%, rgba(14, 16, 20, 0.86) 54%, rgba(14, 16, 20, 0.42) 78%, rgba(14, 16, 20, 0.18) 100%), url(${overviewHeaderBg})`,
  };

  return (
    <section className="ag-overview-page">
      <header className="ag-overview-hero" style={heroStyle}>
        <div className="ag-overview-hero-top">
          <div className="ag-summary-title-block">
            <div className="ag-summary-title-row">
              <h1 className="ag-heading ag-overview-heading">{projectInfo.name}</h1>
              <code className="ag-id-chip">{projectInfo.id}</code>
              <span
                className="ag-status-badge"
                data-status={stats.issueCount > 0 ? 'missing' : 'valid'}
              >
                {stats.issueCount > 0 ? `${stats.issueCount} issues` : 'Healthy'}
              </span>
            </div>
            <p className="ag-prose">
              {projectInfo.description || 'No project architectural description recorded yet.'}
            </p>
          </div>

          <dl className="ag-hero-metrics tabular-nums" aria-label="Project summary counts">
            <div className="ag-hero-metric">
              <dt>Nodes</dt>
              <dd>{stats.nodeCount}</dd>
            </div>
            <div className="ag-hero-metric">
              <dt>Edges</dt>
              <dd>{stats.edgeCount}</dd>
            </div>
            <div className="ag-hero-metric">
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

        <div className="ag-overview-hero-meta">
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
      </header>

      <div className="ag-overview-split">
        <section
          className="ag-overview-pane ag-overview-pane-breakdown"
          aria-labelledby="category-breakdown-heading"
        >
          <div className="ag-pane-header">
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

        <section
          className="ag-overview-pane ag-overview-pane-diagnostics"
          aria-labelledby="diagnostics-heading"
        >
          <div className="ag-pane-header">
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
              <span className="ag-status-badge" data-status="valid">
                Healthy
              </span>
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
                    className="ag-status-badge ag-diag-status"
                    data-status="missing"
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
