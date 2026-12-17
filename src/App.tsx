import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CanvasToolbar } from './components/CanvasToolbar';
import { GraphCanvas, type GraphCanvasHandle } from './components/GraphCanvas';
import { NodeInspector } from './components/NodeInspector';
import { ProjectOverview } from './components/ProjectOverview';
import { SideRail, type WorkbenchView } from './components/SideRail';
import { TopBar } from './components/TopBar';
import type { LayoutMode } from './lib/graphLayout';
import { normalizeProjectRegistries } from './lib/normalizeGraph';
import {
  fetchBridgeHealth,
  fetchProjectRegistries,
  fetchProjects,
  requestShutdown,
} from './lib/piClient';
import type {
  GraphNode,
  NodeCategory,
  ProjectRegistryBundle,
  ProjectSummary,
} from './types/registry';

function getInitialInspectorOpen(): boolean {
  if (typeof window === 'undefined') return true;
  return window.innerWidth >= 960;
}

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

  const [activeView, setActiveView] = useState<WorkbenchView>('graph');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('tiered');
  const [hiddenCategories, setHiddenCategories] = useState<Set<NodeCategory>>(
    () => new Set()
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focusDepth, setFocusDepth] = useState<null | 1 | 2>(null);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(getInitialInspectorOpen);

  const requestSeqRef = useRef(0);
  const prevProjectIdRef = useRef<string | null>(null);
  const canvasRef = useRef<GraphCanvasHandle | null>(null);
  const pendingFocusNodeIdRef = useRef<string | null>(null);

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
        setSelectedNodeId(null);
        setFocusDepth(null);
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
    setSelectedNodeId(null);
    setFocusDepth(null);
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

  useEffect(() => {
    if (prevProjectIdRef.current !== selectedProjectId) {
      prevProjectIdRef.current = selectedProjectId;
      setSelectedNodeId(null);
      setFocusDepth(null);
    }
  }, [selectedProjectId]);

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

  const nodeLookup = useMemo(() => {
    const map = new Map<string, GraphNode>();
    if (!normalizedGraph) return map;
    for (const node of normalizedGraph.nodes) {
      map.set(node.id, node);
    }
    return map;
  }, [normalizedGraph]);

  const selectedNode = useMemo(() => {
    if (!selectedNodeId) return null;
    return nodeLookup.get(selectedNodeId) ?? null;
  }, [nodeLookup, selectedNodeId]);

  useEffect(() => {
    if (selectedNodeId !== null && normalizedGraph && !nodeLookup.has(selectedNodeId)) {
      setSelectedNodeId(null);
      setFocusDepth(null);
    }
  }, [normalizedGraph, nodeLookup, selectedNodeId]);

  const selectedSummary = useMemo(() => {
    if (!selectedProjectId) return null;
    return projects.find((p) => p.id === selectedProjectId) ?? null;
  }, [projects, selectedProjectId]);

  useEffect(() => {
    const handleGlobalEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if (focusDepth !== null) {
        setFocusDepth(null);
      } else if (selectedNodeId !== null) {
        setSelectedNodeId(null);
      }
    };

    window.addEventListener('keydown', handleGlobalEscape);
    return () => window.removeEventListener('keydown', handleGlobalEscape);
  }, [focusDepth, selectedNodeId]);

  useEffect(() => {
    if (activeView !== 'graph' || !normalizedGraph) return;
    if (!pendingFocusNodeIdRef.current) return;
    const frameId = window.requestAnimationFrame(() => {
      const pendingId = pendingFocusNodeIdRef.current;
      pendingFocusNodeIdRef.current = null;
      if (pendingId) {
        canvasRef.current?.focusNode(pendingId);
      }
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [activeView, normalizedGraph]);

  const handleToggleCategory = useCallback((category: NodeCategory) => {
    setHiddenCategories((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  }, []);

  const handleSelectNode = useCallback((nodeId: string | null) => {
    setSelectedNodeId(nodeId);
    if (nodeId === null) {
      setFocusDepth(null);
      return;
    }
    setInspectorOpen(true);
  }, []);

  const handleToggleFocusNode = useCallback(
    (nodeId: string) => {
      if (selectedNodeId === nodeId && focusDepth !== null) {
        setFocusDepth(null);
        return;
      }
      setSelectedNodeId(nodeId);
      setFocusDepth(1);
      setInspectorOpen(true);
    },
    [selectedNodeId, focusDepth]
  );

  const handleChangeFocusDepth = useCallback(
    (depth: null | 1 | 2) => {
      if (depth !== null && selectedNodeId === null) return;
      setFocusDepth(depth);
    },
    [selectedNodeId]
  );

  const handleNavigateNode = useCallback(
    (nodeId: string) => {
      const targetNode = nodeLookup.get(nodeId);
      setSelectedNodeId(nodeId);
      setInspectorOpen(true);

      if (targetNode && hiddenCategories.has(targetNode.category)) {
        setHiddenCategories((prev) => {
          if (!prev.has(targetNode.category)) return prev;
          const next = new Set(prev);
          next.delete(targetNode.category);
          return next;
        });
      }

      if (activeView !== 'graph') {
        pendingFocusNodeIdRef.current = nodeId;
        setActiveView('graph');
        return;
      }

      canvasRef.current?.focusNode(nodeId);
    },
    [activeView, hiddenCategories, nodeLookup]
  );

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

  const hasActiveGraph =
    projects.length > 0 && normalizedGraph !== null && error === null;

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

      <div className="ag-workbench-body">
        <SideRail
          activeView={activeView}
          inspectorOpen={inspectorOpen}
          disabled={!hasActiveGraph}
          onChangeView={setActiveView}
          onToggleInspector={() => setInspectorOpen((open) => !open)}
        />

        <main className="ag-stage">
          {!hasActiveGraph || activeView === 'overview' ? (
            <div className="ag-stage-scroll">
              <ProjectOverview
                projects={projects}
                selectedSummary={selectedSummary}
                graph={normalizedGraph}
                piRoot={piRoot}
                isLoading={isLoading}
                error={error}
                onRetry={() => void loadWorkspace(selectedProjectId)}
              />
            </div>
          ) : (
            <div className="ag-canvas-wrap">
              <GraphCanvas
                ref={canvasRef}
                normalizedGraph={normalizedGraph}
                layoutMode={layoutMode}
                hiddenCategories={hiddenCategories}
                selectedNodeId={selectedNodeId}
                focusDepth={focusDepth}
                onSelectNode={handleSelectNode}
                onToggleFocusNode={handleToggleFocusNode}
              />
              <CanvasToolbar
                nodes={normalizedGraph.nodes}
                countsByCategory={normalizedGraph.stats.byCategory}
                hiddenCategories={hiddenCategories}
                layoutMode={layoutMode}
                selectedNodeId={selectedNodeId}
                focusDepth={focusDepth}
                onToggleCategory={handleToggleCategory}
                onSelectAndFocusNode={handleNavigateNode}
                onChangeLayoutMode={setLayoutMode}
                onChangeFocusDepth={handleChangeFocusDepth}
                onZoomIn={() => canvasRef.current?.zoomIn()}
                onZoomOut={() => canvasRef.current?.zoomOut()}
                onFitView={() => canvasRef.current?.fitView()}
              />
            </div>
          )}
        </main>

        {hasActiveGraph && inspectorOpen ? (
          <NodeInspector
            node={selectedNode}
            graph={normalizedGraph}
            isFocusActive={selectedNode !== null && focusDepth !== null}
            onToggleFocus={() => {
              if (!selectedNode) return;
              handleToggleFocusNode(selectedNode.id);
            }}
            onNavigateNode={handleNavigateNode}
            onCloseDrawer={() => setInspectorOpen(false)}
          />
        ) : null}
      </div>
    </div>
  );
}

export default App;
