import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackupRollbackView } from './components/BackupRollbackView';
import { BlastRadiusPanel } from './components/BlastRadiusPanel';
import { CanvasToolbar } from './components/CanvasToolbar';
import { CssCascadePanel } from './components/CssCascadePanel';
import { GraphCanvas, type GraphCanvasHandle } from './components/GraphCanvas';
import { LensBar } from './components/LensBar';
import { NodeInspector } from './components/NodeInspector';
import { PortabilityView } from './components/PortabilityView';
import { ProjectOverview } from './components/ProjectOverview';
import { SideRail, type WorkbenchView } from './components/SideRail';
import { TelemetryDrawer, type TelemetryTab } from './components/TelemetryDrawer';
import { TopBar } from './components/TopBar';
import { usePiBackups } from './hooks/usePiBackups';
import { usePiHealth } from './hooks/usePiHealth';
import { usePiLiveSync } from './hooks/usePiLiveSync';
import {
  buildBlastRadiusOverlay,
  computeBlastRadius,
  type BlastDirection,
  type BlastMaxHops,
} from './lib/blastRadius';
import {
  analyzeCssCascade,
  buildCssCascadeOverlay,
  type CssCascadeSelection,
} from './lib/cssCascade';
import type { LayoutMode } from './lib/graphLayout';
import {
  buildHealthLensOverlay,
  computeHealthTelemetry,
  type HealthTelemetryResult,
} from './lib/healthOverlay';
import { normalizeProjectRegistries } from './lib/normalizeGraph';
import {
  fetchBridgeHealth,
  fetchProjectRegistries,
  fetchProjects,
  requestShutdown,
} from './lib/piClient';
import type { ImportedRegistryResult } from './lib/registryPortability';
import type {
  GraphNode,
  NodeCategory,
  ProjectRegistryBundle,
  ProjectSummary,
} from './types/registry';
import type { GraphLensMode, GraphLensOverlay, PiRegistryChangedPayload } from './types/telemetry';

const EMPTY_HEALTH_TELEMETRY: HealthTelemetryResult = {
  nodeHealth: new Map(),
  queue: [],
  counts: {
    missing: 0,
    stale: 0,
    orphan: 0,
    unregistered: 0,
    valid: 0,
    errors: 0,
    warnings: 0,
    totalQueue: 0,
  },
};

function getInitialInspectorOpen(): boolean {
  return typeof window === 'undefined' ? true : window.innerWidth >= 960;
}

function buildSnapshotSummary(snap: ProjectRegistryBundle): ProjectSummary {
  return {
    id: snap.project_info.id,
    name: snap.project_info.name,
    description: snap.project_info.description,
    root_path: snap.project_info.root_path,
    updated_at: snap.project_info.updated_at,
    counts: {
      pages: Object.keys(snap.pages.records).length,
      components: Object.keys(snap.components.records).length,
      functionalities: Object.keys(snap.functionalities.records).length,
      stylesheets: Object.keys(snap.stylesheets.records).length,
      assets: Object.keys(snap.assets.records).length,
    },
  };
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
  const [hiddenCategories, setHiddenCategories] = useState<Set<NodeCategory>>(() => new Set());
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focusDepth, setFocusDepth] = useState<null | 1 | 2>(null);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(getInitialInspectorOpen);

  const [lensMode, setLensMode] = useState<GraphLensMode>('architecture');
  const [blastRootNodeId, setBlastRootNodeId] = useState<string | null>(null);
  const [blastDirection, setBlastDirection] = useState<BlastDirection>('reverse');
  const [blastMaxHops, setBlastMaxHops] = useState<BlastMaxHops>('all');
  const [cssSelection, setCssSelection] = useState<CssCascadeSelection>({ kind: 'all' });

  const [telemetryOpen, setTelemetryOpen] = useState(false);
  const [telemetryTab, setTelemetryTab] = useState<TelemetryTab>('issues');
  const [importedSnapshot, setImportedSnapshot] = useState<ImportedRegistryResult | null>(null);
  const isSnapshotMode = importedSnapshot !== null;

  const requestSeqRef = useRef(0);
  const silentRefreshSeqRef = useRef(0);
  const prevProjectIdRef = useRef<string | null>(null);
  const canvasRef = useRef<GraphCanvasHandle | null>(null);
  const pendingFocusNodeIdRef = useRef<string | null>(null);

  const selectedProjectIdRef = useRef(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;

  const importedSnapshotRef = useRef(importedSnapshot);
  importedSnapshotRef.current = importedSnapshot;

  const lensModeRef = useRef(lensMode);
  lensModeRef.current = lensMode;

  const telemetryOpenRef = useRef(telemetryOpen);
  telemetryOpenRef.current = telemetryOpen;

  const telemetryTabRef = useRef(telemetryTab);
  telemetryTabRef.current = telemetryTab;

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
      if (healthResult.status === 'fulfilled') setPiRoot(healthResult.value.piRoot);
      if (listResult.status === 'rejected') throw listResult.reason;

      const nextProjects = listResult.value;
      setProjects(nextProjects);

      if (nextProjects.length === 0) {
        setSelectedProjectId(null);
        setBundle(null);
        setSelectedNodeId(null);
        setBlastRootNodeId(null);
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
      if (seq === requestSeqRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace(null);
  }, [loadWorkspace]);

  const silentRefreshWorkspace = useCallback(async (changedProjectIds?: string[]) => {
    const seq = ++silentRefreshSeqRef.current;
    const navSeq = requestSeqRef.current;
    const targetId = selectedProjectIdRef.current;

    try {
      const nextProjects = await fetchProjects();
      if (seq !== silentRefreshSeqRef.current || navSeq !== requestSeqRef.current) return;

      setProjects(nextProjects);

      if (nextProjects.length === 0) {
        setSelectedProjectId(null);
        setBundle(null);
        setError(null);
        return;
      }

      const resolvedId =
        targetId && nextProjects.some((p) => p.id === targetId) ? targetId : nextProjects[0].id;

      const projectSwitched = resolvedId !== targetId;
      const shouldReloadBundle =
        projectSwitched ||
        !changedProjectIds ||
        changedProjectIds.length === 0 ||
        changedProjectIds.includes(resolvedId);

      if (projectSwitched) setSelectedProjectId(resolvedId);

      if (shouldReloadBundle) {
        const nextBundle = await fetchProjectRegistries(resolvedId);
        if (
          seq !== silentRefreshSeqRef.current ||
          navSeq !== requestSeqRef.current ||
          (!projectSwitched &&
            selectedProjectIdRef.current !== null &&
            selectedProjectIdRef.current !== resolvedId)
        ) {
          return;
        }
        setBundle(nextBundle);
        setError(null);
      }
    } catch {
      // Preserve last valid graph on transient read races during atomic swaps
    }
  }, []);

  const health = usePiHealth({
    selectedProjectId,
    isSnapshotMode,
    lensMode,
    telemetryOpen,
    telemetryTab,
    silentRefreshWorkspace,
  });

  const backupsState = usePiBackups({
    activeView,
    selectedProjectId,
    isSnapshotMode,
    silentRefreshWorkspace,
    runValidationAndDrift: health.runValidationAndDrift,
    onOperationCompleted: health.refreshOperationsIfOpen,
  });

  const {
    runValidate,
    runDriftCheck,
    runValidationAndDrift,
    runIncrementalScan,
    loadOperations,
    resetHealthState,
    handleRegistryChangedHealth,
    handleOperationsUpdated,
    setHasUnreadOperations,
  } = health;

  const { resetBackupState } = backupsState;

  usePiLiveSync({
    onRegistryChanged: useCallback(
      (payload: PiRegistryChangedPayload) => {
        void silentRefreshWorkspace(payload.projectIds);
        handleRegistryChangedHealth(payload.projectIds);
      },
      [silentRefreshWorkspace, handleRegistryChangedHealth]
    ),
    onOperationsUpdated: handleOperationsUpdated,
  });

  const handleSelectProject = useCallback(
    async (projectId: string) => {
      if (!projectId || importedSnapshotRef.current) return;
      const seq = ++requestSeqRef.current;
      setSelectedProjectId(projectId);
      setSelectedNodeId(null);
      setBlastRootNodeId(null);
      setFocusDepth(null);
      setCssSelection({ kind: 'all' });
      resetHealthState();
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
        if (seq === requestSeqRef.current) setIsLoading(false);
      }
    },
    [resetHealthState]
  );

  useEffect(() => {
    if (prevProjectIdRef.current !== selectedProjectId) {
      prevProjectIdRef.current = selectedProjectId;
      resetHealthState();
      resetBackupState();
      setSelectedNodeId(null);
      setBlastRootNodeId(null);
      setFocusDepth(null);
      setCssSelection({ kind: 'all' });

      if (
        selectedProjectId &&
        importedSnapshotRef.current === null &&
        (lensModeRef.current === 'health' ||
          (telemetryOpenRef.current && telemetryTabRef.current === 'issues'))
      ) {
        void runValidationAndDrift(selectedProjectId);
      }
    }
  }, [selectedProjectId, resetHealthState, resetBackupState, runValidationAndDrift]);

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

  const activeBundle = importedSnapshot ? importedSnapshot.bundle : bundle;
  const importedSnapshotName = importedSnapshot
    ? importedSnapshot.bundle.project_info.name || importedSnapshot.bundle.project_info.id
    : null;

  const normalizedGraph = useMemo(
    () => (activeBundle ? normalizeProjectRegistries(activeBundle) : null),
    [activeBundle]
  );

  const nodeLookup = useMemo(() => {
    const map = new Map<string, GraphNode>();
    if (!normalizedGraph) return map;
    for (const node of normalizedGraph.nodes) map.set(node.id, node);
    return map;
  }, [normalizedGraph]);

  const selectedNode = useMemo(
    () => (selectedNodeId ? (nodeLookup.get(selectedNodeId) ?? null) : null),
    [nodeLookup, selectedNodeId]
  );

  useEffect(() => {
    if (selectedNodeId !== null && normalizedGraph && !nodeLookup.has(selectedNodeId)) {
      setSelectedNodeId(null);
      setFocusDepth(null);
    }
  }, [normalizedGraph, nodeLookup, selectedNodeId]);

  useEffect(() => {
    if (blastRootNodeId !== null && normalizedGraph && !nodeLookup.has(blastRootNodeId)) {
      setBlastRootNodeId(null);
    }
  }, [normalizedGraph, nodeLookup, blastRootNodeId]);

  const selectedSummary = useMemo(
    () => (selectedProjectId ? (projects.find((p) => p.id === selectedProjectId) ?? null) : null),
    [projects, selectedProjectId]
  );

  const activeSummary = useMemo<ProjectSummary | null>(
    () => (importedSnapshot ? buildSnapshotSummary(importedSnapshot.bundle) : selectedSummary),
    [importedSnapshot, selectedSummary]
  );

  const activeValidationReport = isSnapshotMode ? null : health.validationReport;
  const activeDriftReport = isSnapshotMode ? null : health.driftReport;

  const healthTelemetry = useMemo(() => {
    if (!normalizedGraph) return EMPTY_HEALTH_TELEMETRY;
    return computeHealthTelemetry(normalizedGraph, activeValidationReport, activeDriftReport);
  }, [normalizedGraph, activeValidationReport, activeDriftReport]);

  const selectedNodeHealth = useMemo(
    () => (selectedNode ? (healthTelemetry.nodeHealth.get(selectedNode.id) ?? null) : null),
    [healthTelemetry, selectedNode]
  );

  const blastResult = useMemo(() => {
    if (!normalizedGraph || lensMode !== 'blast-radius' || !blastRootNodeId) return null;
    return computeBlastRadius(normalizedGraph.nodes, normalizedGraph.edges, blastRootNodeId, {
      direction: blastDirection,
      maxHops: blastMaxHops,
    });
  }, [normalizedGraph, lensMode, blastRootNodeId, blastDirection, blastMaxHops]);

  const cssAnalysis = useMemo(
    () => (normalizedGraph && lensMode === 'css-cascade' ? analyzeCssCascade(normalizedGraph) : null),
    [normalizedGraph, lensMode]
  );

  const activeLensOverlay = useMemo<GraphLensOverlay | null>(() => {
    if (!normalizedGraph) return null;
    switch (lensMode) {
      case 'architecture':
        return null;
      case 'blast-radius':
        return buildBlastRadiusOverlay(blastResult, normalizedGraph.edges);
      case 'css-cascade':
        return cssAnalysis ? buildCssCascadeOverlay(normalizedGraph, cssAnalysis, cssSelection) : null;
      case 'health':
        return buildHealthLensOverlay(
          normalizedGraph.nodes,
          healthTelemetry.nodeHealth,
          normalizedGraph.edges
        );
    }
  }, [normalizedGraph, lensMode, blastResult, cssAnalysis, cssSelection, healthTelemetry]);

  useEffect(() => {
    const handleGlobalEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if (focusDepth !== null) {
        setFocusDepth(null);
      } else if (lensMode !== 'architecture') {
        setLensMode('architecture');
      } else if (selectedNodeId !== null) {
        setSelectedNodeId(null);
      }
    };

    window.addEventListener('keydown', handleGlobalEscape);
    return () => window.removeEventListener('keydown', handleGlobalEscape);
  }, [focusDepth, lensMode, selectedNodeId]);

  useEffect(() => {
    if (activeView !== 'graph' || !normalizedGraph || !pendingFocusNodeIdRef.current) return;
    const frameId = window.requestAnimationFrame(() => {
      const pendingId = pendingFocusNodeIdRef.current;
      pendingFocusNodeIdRef.current = null;
      if (pendingId) canvasRef.current?.focusNode(pendingId);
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

  const focusAndInspectNode = useCallback(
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

  const handleCanvasSelectNode = useCallback((nodeId: string | null) => {
    setSelectedNodeId(nodeId);
    if (nodeId === null) {
      setFocusDepth(null);
      return;
    }
    setBlastRootNodeId(nodeId);
    setInspectorOpen(true);
  }, []);

  const handleSearchSelectNode = useCallback(
    (nodeId: string) => {
      setBlastRootNodeId(nodeId);
      focusAndInspectNode(nodeId);
    },
    [focusAndInspectNode]
  );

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

  const handlePivotBlastRoot = useCallback(
    (nodeId: string) => {
      setBlastRootNodeId(nodeId);
      focusAndInspectNode(nodeId);
    },
    [focusAndInspectNode]
  );

  const handleAnalyzeBlastRadius = useCallback(
    (nodeId: string) => {
      setBlastRootNodeId(nodeId);
      setLensMode('blast-radius');
      focusAndInspectNode(nodeId);
    },
    [focusAndInspectNode]
  );

  const ensureIssuesLoaded = useCallback(
    (projectId: string | null) => {
      if (!projectId || importedSnapshotRef.current !== null) return;
      if ((!health.validationReport && !health.driftReport) || health.isValidationStale) {
        void runValidationAndDrift(projectId);
      }
    },
    [health.validationReport, health.driftReport, health.isValidationStale, runValidationAndDrift]
  );

  const handleImportSnapshot = useCallback((result: ImportedRegistryResult) => {
    setImportedSnapshot(result);
    setSelectedNodeId(null);
    setBlastRootNodeId(null);
    setFocusDepth(null);
    setCssSelection({ kind: 'all' });
    setLensMode('architecture');
    setHiddenCategories(new Set());
    setActiveView('graph');
  }, []);

  const handleExitSnapshot = useCallback(() => {
    setImportedSnapshot(null);
    setSelectedNodeId(null);
    setBlastRootNodeId(null);
    setFocusDepth(null);
    setCssSelection({ kind: 'all' });
    setLensMode('architecture');
    setHiddenCategories(new Set());

    const activeId = selectedProjectIdRef.current;
    if (activeId) {
      void silentRefreshWorkspace([activeId]);
      if (telemetryOpenRef.current && telemetryTabRef.current === 'issues') {
        void runValidationAndDrift(activeId);
      }
    }
  }, [silentRefreshWorkspace, runValidationAndDrift]);

  const handleChangeLens = useCallback(
    (nextLens: GraphLensMode) => {
      setLensMode(nextLens);
      if (nextLens === 'blast-radius') {
        setBlastRootNodeId((prev) => prev ?? selectedNodeId);
      } else if (nextLens === 'health') {
        ensureIssuesLoaded(selectedProjectId);
      }
    },
    [selectedNodeId, selectedProjectId, ensureIssuesLoaded]
  );

  const handleOpenIssuesQueue = useCallback(() => {
    setTelemetryTab('issues');
    setTelemetryOpen(true);
    ensureIssuesLoaded(selectedProjectId);
  }, [selectedProjectId, ensureIssuesLoaded]);

  const handleToggleTelemetry = useCallback(
    (tab: TelemetryTab) => {
      if (telemetryOpen && telemetryTab === tab) {
        setTelemetryOpen(false);
        return;
      }
      setTelemetryTab(tab);
      setTelemetryOpen(true);
      if (tab === 'operations') {
        setHasUnreadOperations(false);
      } else {
        ensureIssuesLoaded(selectedProjectId);
      }
    },
    [telemetryOpen, telemetryTab, selectedProjectId, ensureIssuesLoaded, setHasUnreadOperations]
  );

  const handleSelectTelemetryTab = useCallback(
    (tab: TelemetryTab) => {
      setTelemetryTab(tab);
      if (tab === 'operations') {
        setHasUnreadOperations(false);
      } else {
        ensureIssuesLoaded(selectedProjectId);
      }
    },
    [selectedProjectId, ensureIssuesLoaded, setHasUnreadOperations]
  );

  if (isStopped) {
    return (
      <main className="ag-stopped-screen">
        <section className="ag-stopped-card" role="status">
          <div className="ag-status-header">
            <span className="ag-status-badge" data-status="virtual">
              Stopped
            </span>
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
    normalizedGraph !== null && (isSnapshotMode || (projects.length > 0 && error === null));

  return (
    <div className="ag-shell">
      <TopBar
        projects={projects}
        selectedProjectId={selectedProjectId}
        stats={normalizedGraph?.stats ?? null}
        isLoading={isLoading}
        isShuttingDown={isShuttingDown}
        issueCountOverride={normalizedGraph ? healthTelemetry.counts.totalQueue : undefined}
        hasErrors={normalizedGraph ? healthTelemetry.counts.errors > 0 : undefined}
        isValidating={health.isValidating}
        importedSnapshotName={importedSnapshotName}
        onExitSnapshot={handleExitSnapshot}
        onSelectProject={(id) => void handleSelectProject(id)}
        onRefresh={() => {
          if (!isSnapshotMode) void loadWorkspace(selectedProjectId);
        }}
        onValidate={() => {
          if (!isSnapshotMode && selectedProjectId) void runValidationAndDrift(selectedProjectId);
        }}
        onOpenIssuesQueue={handleOpenIssuesQueue}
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
          telemetryOpen={telemetryOpen}
          telemetryTab={telemetryTab}
          issueCount={normalizedGraph ? healthTelemetry.counts.totalQueue : 0}
          hasErrors={healthTelemetry.counts.errors > 0}
          hasUnreadOperations={health.hasUnreadOperations}
          disabled={!hasActiveGraph}
          onChangeView={setActiveView}
          onToggleInspector={() => setInspectorOpen((open) => !open)}
          onToggleTelemetry={handleToggleTelemetry}
        />

        <main className="ag-stage">
          {activeView === 'portability' ? (
            <PortabilityView
              bundle={activeBundle}
              isSnapshotReadOnly={isSnapshotMode}
              onImportSnapshot={handleImportSnapshot}
              onExitSnapshot={handleExitSnapshot}
            />
          ) : activeView === 'backups' ? (
            <BackupRollbackView
              projectId={selectedProjectId}
              currentBundle={bundle}
              backups={backupsState.backups}
              selectedBackupId={backupsState.selectedBackupId}
              selectedSnapshotBundle={backupsState.selectedSnapshotBundle}
              isLoadingBackups={backupsState.isLoadingBackups}
              isLoadingSnapshot={backupsState.isLoadingSnapshot}
              isCreatingBackup={backupsState.isCreatingBackup}
              isRollingBack={backupsState.isRollingBack}
              reconcileReport={backupsState.reconcileReport}
              isRunningReconcile={backupsState.isRunningReconcile}
              errorMessage={backupsState.backupError}
              isSnapshotReadOnly={isSnapshotMode}
              onRefreshBackups={() => {
                if (selectedProjectId) void backupsState.loadBackups(selectedProjectId);
              }}
              onSelectBackup={backupsState.selectBackup}
              onCreateBackup={backupsState.createBackup}
              onConfirmRollback={backupsState.confirmRollback}
              onPreviewReconcile={() => void backupsState.previewReconcile()}
              onApplyReconcile={(pruneMissing) => void backupsState.applyReconcile(pruneMissing)}
            />
          ) : !hasActiveGraph || activeView === 'overview' ? (
            <div className="ag-stage-scroll">
              <ProjectOverview
                projects={isSnapshotMode && activeSummary ? [activeSummary] : projects}
                selectedSummary={activeSummary}
                graph={normalizedGraph}
                piRoot={piRoot}
                isLoading={isSnapshotMode ? false : isLoading}
                error={isSnapshotMode ? null : error}
                onRetry={() => void loadWorkspace(selectedProjectId)}
              />
            </div>
          ) : (
            <>
              <LensBar
                lensMode={lensMode}
                onChangeLens={handleChangeLens}
                healthCounts={healthTelemetry.counts}
                isValidating={health.isValidating}
                isScanning={health.isScanning}
                isValidationStale={isSnapshotMode ? false : health.isValidationStale}
                onValidate={() => {
                  if (!isSnapshotMode && selectedProjectId) void runValidationAndDrift(selectedProjectId);
                }}
                onIncrementalScan={() => {
                  if (!isSnapshotMode && selectedProjectId) void runIncrementalScan(selectedProjectId);
                }}
                onOpenIssuesQueue={handleOpenIssuesQueue}
              />

              <div className="ag-canvas-wrap">
                <GraphCanvas
                  ref={canvasRef}
                  normalizedGraph={normalizedGraph}
                  layoutMode={layoutMode}
                  hiddenCategories={hiddenCategories}
                  selectedNodeId={selectedNodeId}
                  focusDepth={focusDepth}
                  lensOverlay={activeLensOverlay}
                  onSelectNode={handleCanvasSelectNode}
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
                  onSelectAndFocusNode={handleSearchSelectNode}
                  onChangeLayoutMode={setLayoutMode}
                  onChangeFocusDepth={handleChangeFocusDepth}
                  onZoomIn={() => canvasRef.current?.zoomIn()}
                  onZoomOut={() => canvasRef.current?.zoomOut()}
                  onFitView={() => canvasRef.current?.fitView()}
                />
                {lensMode === 'blast-radius' ? (
                  <BlastRadiusPanel
                    rootNode={blastRootNodeId ? (nodeLookup.get(blastRootNodeId) ?? null) : null}
                    nodeLookup={nodeLookup}
                    result={blastResult}
                    direction={blastDirection}
                    maxHops={blastMaxHops}
                    onChangeDirection={setBlastDirection}
                    onChangeMaxHops={setBlastMaxHops}
                    onInspectNode={focusAndInspectNode}
                    onPivotRoot={handlePivotBlastRoot}
                    onClose={() => setLensMode('architecture')}
                  />
                ) : null}
                {lensMode === 'css-cascade' && cssAnalysis ? (
                  <CssCascadePanel
                    analysis={cssAnalysis}
                    selection={cssSelection}
                    nodeLookup={nodeLookup}
                    onChangeSelection={setCssSelection}
                    onNavigateNode={focusAndInspectNode}
                    onClose={() => setLensMode('architecture')}
                  />
                ) : null}
              </div>
            </>
          )}

          <TelemetryDrawer
            isOpen={telemetryOpen}
            activeTab={telemetryTab}
            onChangeTab={handleSelectTelemetryTab}
            onClose={() => setTelemetryOpen(false)}
            activeProjectId={isSnapshotMode ? null : selectedProjectId}
            health={healthTelemetry}
            validationReport={activeValidationReport}
            driftReport={activeDriftReport}
            isValidating={health.isValidating}
            isScanning={health.isScanning}
            validationError={isSnapshotMode ? null : health.validationError}
            onRunValidate={() => {
              if (!isSnapshotMode && selectedProjectId) void runValidate(selectedProjectId);
            }}
            onRunDriftCheck={() => {
              if (!isSnapshotMode && selectedProjectId) void runDriftCheck(selectedProjectId);
            }}
            onRunIncrementalScan={() => {
              if (!isSnapshotMode && selectedProjectId) void runIncrementalScan(selectedProjectId);
            }}
            onOpenReconcile={() => setActiveView('backups')}
            onNavigateNode={focusAndInspectNode}
            operations={health.operations}
            isLoadingOperations={health.isLoadingOperations}
            operationsError={health.operationsError}
            operationsScope={health.operationsScope}
            onChangeOperationsScope={health.setOperationsScope}
            onRefreshOperations={() => {
              void loadOperations(health.operationsScope, selectedProjectId);
            }}
          />
        </main>

        {hasActiveGraph ? (
          <div
            className="ag-inspector-dock"
            data-open={inspectorOpen ? 'true' : 'false'}
            aria-hidden={!inspectorOpen}
            inert={!inspectorOpen}
          >
            <NodeInspector
              node={selectedNode}
              graph={normalizedGraph}
              isFocusActive={selectedNode !== null && focusDepth !== null}
              healthSummary={selectedNodeHealth}
              isBlastRadiusActive={
                lensMode === 'blast-radius' &&
                selectedNode !== null &&
                blastRootNodeId === selectedNode.id
              }
              projectRootPath={activeBundle?.project_info.root_path ?? null}
              piRoot={piRoot}
              onToggleFocus={() => {
                if (!selectedNode) return;
                handleToggleFocusNode(selectedNode.id);
              }}
              onAnalyzeBlastRadius={handleAnalyzeBlastRadius}
              onNavigateNode={focusAndInspectNode}
              onCloseDrawer={() => setInspectorOpen(false)}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default App;
