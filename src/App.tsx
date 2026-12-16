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
    );
  }

  return (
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
  );
}

export default App;
