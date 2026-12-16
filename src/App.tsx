import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ProjectOverview } from './components/ProjectOverview';
import { TopBar } from './components/TopBar';
import { normalizeProjectRegistries } from './lib/normalizeGraph';
import {
  fetchBridgeHealth,
  fetchProjectRegistries,
  fetchProjects,
  requestShutdown,
} from './lib/piClient';
import type { ProjectRegistryBundle, ProjectSummary } from './types/registry';

const WORKBENCH_CSS = `
::selection {
  background: var(--accent-purple-dim);
  color: var(--text-primary);
}

::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

::-webkit-scrollbar-track {
  background: var(--bg-canvas);
}

::-webkit-scrollbar-thumb {
  background: var(--border-strong);
  border-radius: 9999px;
}

.ag-shell {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  background-color: var(--bg-canvas);
  color: var(--text-primary);
}

.ag-topbar {
  height: 48px;
  min-height: 48px;
  padding: 0 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  background-color: var(--bg-rail);
  border-bottom: 1px solid var(--border-subtle);
}

.ag-topbar-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.ag-brand-title {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--text-primary);
}

.ag-brand-badge {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-secondary);
  background-color: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: 9999px;
  padding: 2px 8px;
}

.ag-topbar-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.ag-select-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-secondary);
}

.ag-select-label {
  color: var(--text-muted);
}

.ag-select {
  height: 30px;
  min-width: 190px;
  max-width: 280px;
  padding: 0 10px;
  font-size: 12.5px;
  background-color: var(--bg-card);
  color: var(--text-primary);
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
  outline: none;
  transition: border-color 150ms ease, background-color 150ms ease;
}

.ag-select:hover:not(:disabled) {
  border-color: var(--border-strong);
  background-color: var(--bg-card-hover);
}

.ag-select:focus-visible {
  border-color: var(--accent-purple);
  box-shadow: 0 0 0 2px var(--accent-purple-dim);
}

.ag-select:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.ag-telemetry-strip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ag-telemetry-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 9px;
  font-size: 12px;
  color: var(--text-secondary);
  background-color: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
}

.ag-dot,
.ag-node-circle {
  width: 7px;
  height: 7px;
  border-radius: 9999px;
  flex-shrink: 0;
}

.ag-node-circle {
  width: 9px;
  height: 9px;
}

.ag-dot-lg {
  width: 10px;
  height: 10px;
  border-radius: 9999px;
  flex-shrink: 0;
}

.ag-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 11px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
  background-color: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 150ms ease, border-color 150ms ease;
}

.ag-btn:hover:not(:disabled) {
  background-color: var(--bg-card-hover);
  border-color: var(--border-strong);
}

.ag-btn:focus-visible {
  outline: none;
  border-color: var(--accent-purple);
  box-shadow: 0 0 0 2px var(--accent-purple-dim);
}

.ag-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.ag-btn-primary {
  background-color: var(--accent-purple-dim);
  border-color: var(--accent-purple-border);
  color: var(--text-primary);
}

.ag-btn-primary:hover:not(:disabled) {
  background-color: rgba(139, 92, 246, 0.22);
  border-color: var(--accent-purple);
}

.ag-btn-danger {
  background-color: rgba(239, 68, 68, 0.14);
  border-color: rgba(239, 68, 68, 0.45);
  color: #fecaca;
}

.ag-btn-danger:hover:not(:disabled) {
  background-color: rgba(239, 68, 68, 0.22);
  border-color: var(--status-missing);
}

.ag-shutdown-confirm {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ag-main {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.ag-workspace {
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: 20px 24px 32px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  flex: 1;
}

.ag-workspace-centered {
  justify-content: center;
  align-items: center;
}

.ag-card-primary {
  background-color: var(--bg-panel);
  border: 1px solid var(--accent-purple-border);
  border-radius: 10px;
  padding: 20px;
}

.ag-empty-card {
  width: 100%;
  max-width: 660px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.ag-empty-header {
  display: flex;
  align-items: center;
  gap: 14px;
}

.ag-empty-orb {
  width: 34px;
  height: 34px;
  border-radius: 9999px;
  border: 1px solid var(--accent-purple-border);
  background-color: var(--accent-purple-dim);
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.ag-empty-orb-core {
  width: 10px;
  height: 10px;
  border-radius: 9999px;
  background-color: var(--accent-purple);
}

.ag-heading {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--text-primary);
}

.ag-muted-line {
  margin: 4px 0 0;
  font-size: 12.5px;
  color: var(--text-secondary);
}

.ag-prose {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--text-secondary);
  max-width: 72ch;
}

.ag-inline-code {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-primary);
  background-color: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: 4px;
  padding: 1px 5px;
}

.ag-code-block {
  margin: 0;
  padding: 12px 14px;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-primary);
  background-color: var(--bg-canvas);
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.ag-actions-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.ag-summary-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
}

.ag-summary-title-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
  min-width: 240px;
}

.ag-summary-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.ag-id-chip {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-secondary);
  background-color: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: 5px;
  padding: 2px 7px;
}

.ag-summary-metrics {
  margin: 0;
  display: flex;
  align-items: stretch;
  gap: 10px;
}

.ag-metric-cell {
  min-width: 82px;
  padding: 8px 12px;
  background-color: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.ag-metric-cell dt {
  font-size: 11px;
  color: var(--text-muted);
}

.ag-metric-cell dd {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  color: var(--text-primary);
}

.ag-summary-meta {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.ag-meta-item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
}

.ag-meta-label {
  color: var(--text-muted);
}

.ag-meta-value {
  color: var(--text-secondary);
}

.ag-tag-list {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ag-tag {
  font-size: 11.5px;
  color: var(--text-secondary);
  background-color: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: 9999px;
  padding: 2px 9px;
}

.ag-overview-grid {
  display: grid;
  grid-template-columns: minmax(280px, 360px) 1fr;
  gap: 16px;
  align-items: start;
}

.ag-panel {
  background-color: var(--bg-panel);
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.ag-status-panel {
  max-width: 580px;
}

.ag-status-header {
  display: flex;
  align-items: center;
  gap: 10px;
}

.ag-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.ag-panel-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.ag-panel-meta,
.ag-diag-counters {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  color: var(--text-muted);
}

.ag-category-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ag-category-row {
  display: grid;
  grid-template-columns: 128px 1fr 40px;
  align-items: center;
  gap: 12px;
  font-size: 13px;
}

.ag-category-label {
  display: flex;
  align-items: center;
  gap: 9px;
  color: var(--text-primary);
}

.ag-category-bar-track {
  height: 4px;
  border-radius: 9999px;
  background-color: var(--bg-card);
  overflow: hidden;
}

.ag-category-bar-fill {
  height: 100%;
  border-radius: 9999px;
  opacity: 0.85;
  transition: width 200ms ease-out;
}

.ag-category-count {
  text-align: right;
  color: var(--text-secondary);
  font-size: 12.5px;
}

.ag-clean-health {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  font-size: 13px;
  color: var(--text-secondary);
  background-color: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
}

.ag-diag-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ag-diag-item {
  display: grid;
  grid-template-columns: auto auto 1fr;
  align-items: baseline;
  gap: 10px;
  padding: 9px 11px;
  font-size: 12.5px;
  background-color: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
}

.ag-diag-badge {
  font-family: var(--font-mono);
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--border-strong);
  color: var(--status-stale);
}

.ag-diag-badge[data-type='missing_file'] {
  color: #fca5a5;
  border-color: rgba(239, 68, 68, 0.4);
}

.ag-diag-record {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-primary);
}

.ag-diag-msg {
  color: var(--text-secondary);
}

.ag-banner-error {
  margin: 12px 24px 0;
  padding: 10px 14px;
  background-color: rgba(239, 68, 68, 0.12);
  border: 1px solid rgba(239, 68, 68, 0.4);
  border-radius: 8px;
  font-size: 12.5px;
  color: #fecaca;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.ag-stopped-screen {
  min-height: 100%;
  display: grid;
  place-items: center;
  padding: 24px;
  background-color: var(--bg-canvas);
}

.ag-stopped-card {
  max-width: 460px;
  padding: 22px 24px;
  background-color: var(--bg-panel);
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ag-skeleton-card {
  height: 148px;
  border-radius: 10px;
  background-color: var(--bg-panel);
  border: 1px solid var(--border-subtle);
}

.ag-skeleton-panel {
  height: 220px;
  border-radius: 10px;
  background-color: var(--bg-panel);
  border: 1px solid var(--border-subtle);
}

@media (max-width: 860px) {
  .ag-topbar {
    height: auto;
    padding: 10px 14px;
    flex-wrap: wrap;
  }
  .ag-overview-grid {
    grid-template-columns: 1fr;
  }
}
`;

export function App() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [bundle, setBundle] = useState<ProjectRegistryBundle | null>(null);
  const [piRoot, setPiRoot] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shutdownError, setShutdownError] = useState<string | null>(null);
  const [isShuttingDown, setIsShuttingDown] = useState(false);
  const [isStopped, setIsStopped] = useState(false);

  const requestSeqRef = useRef(0);

  const loadWorkspace = useCallback(async (preferredId?: string | null) => {
    const seq = ++requestSeqRef.current;
    setIsLoading(true);
    setError(null);

    try {
      const [healthResult, listResult] = await Promise.allSettled([
        fetchBridgeHealth(),
        fetchProjects(),
      ]);

      if (seq !== requestSeqRef.current) return;

      if (healthResult.status === 'fulfilled') {
        setPiRoot(healthResult.value.piRoot);
      }

      if (listResult.status === 'rejected') {
        throw listResult.reason;
      }

      const nextProjects = listResult.value;
      setProjects(nextProjects);

      if (nextProjects.length === 0) {
        setSelectedProjectId(null);
        setBundle(null);
        return;
      }

      const nextId =
        preferredId && nextProjects.some((p) => p.id === preferredId)
          ? preferredId
          : nextProjects[0].id;

      setSelectedProjectId(nextId);
      const nextBundle = await fetchProjectRegistries(nextId);
      if (seq !== requestSeqRef.current) return;
      setBundle(nextBundle);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load ProjectIntelligence data');
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadWorkspace(null);
  }, [loadWorkspace]);

  const handleSelectProject = useCallback(async (projectId: string) => {
    if (!projectId) return;
    const seq = ++requestSeqRef.current;
    setSelectedProjectId(projectId);
    setIsLoading(true);
    setError(null);

    try {
      const nextBundle = await fetchProjectRegistries(projectId);
      if (seq !== requestSeqRef.current) return;
      setBundle(nextBundle);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load project registries');
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  const handleConfirmShutdown = useCallback(async () => {
    setShutdownError(null);
    setIsShuttingDown(true);
    try {
      await requestShutdown();
      setIsStopped(true);
    } catch (err) {
      setShutdownError(err instanceof Error ? err.message : 'Shutdown request failed');
      setIsShuttingDown(false);
    }
  }, []);

  const normalizedGraph = useMemo(() => {
    if (!bundle) return null;
    return normalizeProjectRegistries(bundle);
  }, [bundle]);

  const selectedSummary = useMemo(() => {
    if (!selectedProjectId) return null;
    return projects.find((p) => p.id === selectedProjectId) ?? null;
  }, [projects, selectedProjectId]);

  if (isStopped) {
    return (
      <>
        <style>{WORKBENCH_CSS}</style>
        <main className="ag-stopped-screen">
          <section className="ag-stopped-card" role="status">
            <div className="ag-status-header">
              <span className="ag-dot-lg" style={{ backgroundColor: 'var(--text-muted)' }} />
              <h1 className="ag-heading">AG-CF.Graph Stopped</h1>
            </div>
            <p className="ag-prose">
              Local server terminated. You can close this browser tab.
            </p>
          </section>
        </main>
      </>
    );
  }

  return (
    <>
      <style>{WORKBENCH_CSS}</style>
      <div className="ag-shell">
        <TopBar
          projects={projects}
          selectedProjectId={selectedProjectId}
          stats={normalizedGraph?.stats ?? null}
          isLoading={isLoading}
          isShuttingDown={isShuttingDown}
          onSelectProject={(id) => void handleSelectProject(id)}
          onRefresh={() => void loadWorkspace(selectedProjectId)}
          onConfirmShutdown={() => void handleConfirmShutdown()}
        />

        {shutdownError ? (
          <div className="ag-banner-error" role="alert">
            <span>Shutdown failed: {shutdownError}</span>
            <button type="button" className="ag-btn" onClick={() => setShutdownError(null)}>
              Dismiss
            </button>
          </div>
        ) : null}

        <main className="ag-main">
          <ProjectOverview
            projects={projects}
            selectedSummary={selectedSummary}
            graph={normalizedGraph}
            piRoot={piRoot}
            isLoading={isLoading}
            error={error}
            onRetry={() => void loadWorkspace(selectedProjectId)}
          />
        </main>
      </div>
    </>
  );
}

export default App;
