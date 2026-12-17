import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BlastRadiusPanel } from './components/BlastRadiusPanel';
import { CanvasToolbar } from './components/CanvasToolbar';
import { CssCascadePanel } from './components/CssCascadePanel';
import { GraphCanvas, type GraphCanvasHandle } from './components/GraphCanvas';
import { LensBar } from './components/LensBar';
import { NodeInspector } from './components/NodeInspector';
import { ProjectOverview } from './components/ProjectOverview';
import { SideRail, type WorkbenchView } from './components/SideRail';
import { TelemetryDrawer, type TelemetryTab } from './components/TelemetryDrawer';
import { TopBar } from './components/TopBar';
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
  fetchOperationsLog,
  fetchProjectDrift,
  fetchProjectRegistries,
  fetchProjects,
  fetchProjectValidation,
  requestShutdown,
  triggerIncrementalScan,
} from './lib/piClient';
import type {
  GraphNode,
  NodeCategory,
  ProjectRegistryBundle,
  ProjectSummary,
} from './types/registry';
import type {
  DriftScanReport,
  GraphLensMode,
  GraphLensOverlay,
  OperationLogEntry,
  PiRegistryChangedPayload,
  ValidationReport,
} from './types/telemetry';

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

  const [lensMode, setLensMode] = useState<GraphLensMode>('architecture');
  const [blastRootNodeId, setBlastRootNodeId] = useState<string | null>(null);
  const [blastDirection, setBlastDirection] = useState<BlastDirection>('reverse');
  const [blastMaxHops, setBlastMaxHops] = useState<BlastMaxHops>('all');
  const [cssSelection, setCssSelection] = useState<CssCascadeSelection>({ kind: 'all' });

  const [validationReport, setValidationReport] = useState<ValidationReport | null>(null);
  const [driftReport, setDriftReport] = useState<DriftScanReport | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isValidationStale, setIsValidationStale] = useState(false);

  const [telemetryOpen, setTelemetryOpen] = useState(false);
  const [telemetryTab, setTelemetryTab] = useState<TelemetryTab>('issues');
  const [operations, setOperations] = useState<OperationLogEntry[]>([]);
  const [isLoadingOperations, setIsLoadingOperations] = useState(false);
  const [operationsError, setOperationsError] = useState<string | null>(null);
  const [operationsScope, setOperationsScope] = useState<'project' | 'all'>('project');
  const [hasUnreadOperations, setHasUnreadOperations] = useState(false);

  const requestSeqRef = useRef(0);
  const silentRefreshSeqRef = useRef(0);
  const validationSeqRef = useRef(0);
  const scanSeqRef = useRef(0);
  const opsSeqRef = useRef(0);

  const prevProjectIdRef = useRef<string | null>(null);
  const canvasRef = useRef<GraphCanvasHandle | null>(null);
  const pendingFocusNodeIdRef = useRef<string | null>(null);
  const healthDebounceTimerRef = useRef<number | null>(null);

  const selectedProjectIdRef = useRef(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;

  const lensModeRef = useRef(lensMode);
  lensModeRef.current = lensMode;

  const telemetryOpenRef = useRef(telemetryOpen);
  telemetryOpenRef.current = telemetryOpen;

  const telemetryTabRef = useRef(telemetryTab);
  telemetryTabRef.current = telemetryTab;

  const operationsScopeRef = useRef(operationsScope);
  operationsScopeRef.current = operationsScope;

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
      setError(
        err instanceof Error ? err.message : 'Failed to load ProjectIntelligence data'
      );
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
      }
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
      if (seq !== silentRefreshSeqRef.current || navSeq !== requestSeqRef.current) {
        return;
      }

      setProjects(nextProjects);

      if (nextProjects.length === 0) {
        setSelectedProjectId(null);
        setBundle(null);
        setError(null);
        return;
      }

      const resolvedId =
        targetId && nextProjects.some((p) => p.id === targetId)
          ? targetId
          : nextProjects[0].id;

      const projectSwitched = resolvedId !== targetId;
      const shouldReloadBundle =
        projectSwitched ||
        !changedProjectIds ||
        changedProjectIds.length === 0 ||
        changedProjectIds.includes(resolvedId);

      if (projectSwitched) {
        setSelectedProjectId(resolvedId);
      }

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

  const loadOperations = useCallback(
    async (scope: 'project' | 'all', projectId: string | null) => {
      if (scope === 'project' && !projectId) {
        opsSeqRef.current += 1;
        setOperations([]);
        setOperationsError(null);
        setIsLoadingOperations(false);
        return;
      }

      const seq = ++opsSeqRef.current;
      setIsLoadingOperations(true);
      setOperationsError(null);

      try {
        const entries = await fetchOperationsLog({
          projectId: scope === 'project' ? (projectId ?? undefined) : undefined,
          limit: 80,
        });
        if (seq !== opsSeqRef.current) return;
        setOperations(entries);
      } catch (err) {
        if (seq !== opsSeqRef.current) return;
        setOperationsError(
          err instanceof Error ? err.message : 'Failed to load operations log'
        );
      } finally {
        if (seq === opsSeqRef.current) {
          setIsLoadingOperations(false);
        }
      }
    },
    []
  );

  const runValidate = useCallback(async (projectId: string) => {
    const seq = ++validationSeqRef.current;
    setIsValidating(true);
    setValidationError(null);

    try {
      const report = await fetchProjectValidation(projectId);
      if (
        seq !== validationSeqRef.current ||
        selectedProjectIdRef.current !== projectId
      ) {
        return;
      }
      setValidationReport(report);
      setIsValidationStale(false);
    } catch (err) {
      if (
        seq !== validationSeqRef.current ||
        selectedProjectIdRef.current !== projectId
      ) {
        return;
      }
      setValidationError(
        err instanceof Error ? err.message : 'Registry validation failed'
      );
    } finally {
      if (seq === validationSeqRef.current) {
        setIsValidating(false);
      }
    }
  }, []);

  const runDriftCheck = useCallback(async (projectId: string) => {
    const seq = ++validationSeqRef.current;
    setIsValidating(true);
    setValidationError(null);

    try {
      const report = await fetchProjectDrift(projectId);
      if (
        seq !== validationSeqRef.current ||
        selectedProjectIdRef.current !== projectId
      ) {
        return;
      }
      setDriftReport(report);
      setIsValidationStale(false);
    } catch (err) {
      if (
        seq !== validationSeqRef.current ||
        selectedProjectIdRef.current !== projectId
      ) {
        return;
      }
      setValidationError(
        err instanceof Error ? err.message : 'Source drift scan failed'
      );
    } finally {
      if (seq === validationSeqRef.current) {
        setIsValidating(false);
      }
    }
  }, []);

  const runValidationAndDrift = useCallback(async (projectId: string) => {
    const seq = ++validationSeqRef.current;
    setIsValidating(true);
    setValidationError(null);

    try {
      const [valResult, driftResult] = await Promise.allSettled([
        fetchProjectValidation(projectId),
        fetchProjectDrift(projectId),
      ]);

      if (
        seq !== validationSeqRef.current ||
        selectedProjectIdRef.current !== projectId
      ) {
        return;
      }

      const errors: string[] = [];
      if (valResult.status === 'fulfilled') {
        setValidationReport(valResult.value);
      } else {
        errors.push(
          valResult.reason instanceof Error
            ? valResult.reason.message
            : 'Registry validation failed'
        );
      }

      if (driftResult.status === 'fulfilled') {
        setDriftReport(driftResult.value);
      } else {
        errors.push(
          driftResult.reason instanceof Error
            ? driftResult.reason.message
            : 'Source drift scan failed'
        );
      }

      if (errors.length > 0) {
        setValidationError(errors.join(' · '));
      } else {
        setIsValidationStale(false);
      }
    } finally {
      if (seq === validationSeqRef.current) {
        setIsValidating(false);
      }
    }
  }, []);

  const runIncrementalScan = useCallback(
    async (projectId: string) => {
      const seq = ++scanSeqRef.current;
      if (healthDebounceTimerRef.current !== null) {
        window.clearTimeout(healthDebounceTimerRef.current);
        healthDebounceTimerRef.current = null;
      }

      setIsScanning(true);
      setValidationError(null);

      try {
        const report = await triggerIncrementalScan(projectId);
        if (
          seq !== scanSeqRef.current ||
          selectedProjectIdRef.current !== projectId
        ) {
          return;
        }
        setDriftReport(report);
        await silentRefreshWorkspace([projectId]);
        if (
          seq !== scanSeqRef.current ||
          selectedProjectIdRef.current !== projectId
        ) {
          return;
        }
        await runValidationAndDrift(projectId);
        if (telemetryOpenRef.current && telemetryTabRef.current === 'operations') {
          void loadOperations(operationsScopeRef.current, projectId);
        }
      } catch (err) {
        if (
          seq !== scanSeqRef.current ||
          selectedProjectIdRef.current !== projectId
        ) {
          return;
        }
        setValidationError(
          err instanceof Error ? err.message : 'Incremental scan failed'
        );
      } finally {
        if (seq === scanSeqRef.current) {
          setIsScanning(false);
        }
      }
    },
    [silentRefreshWorkspace, runValidationAndDrift, loadOperations]
  );

  usePiLiveSync({
    onRegistryChanged: useCallback(
      (payload: PiRegistryChangedPayload) => {
        void silentRefreshWorkspace(payload.projectIds);

        const activeId = selectedProjectIdRef.current;
        const touchesActive = Boolean(
          activeId &&
            (payload.projectIds.length === 0 || payload.projectIds.includes(activeId))
        );

        if (touchesActive && activeId) {
          setIsValidationStale(true);
          const healthUiActive =
            lensModeRef.current === 'health' ||
            (telemetryOpenRef.current && telemetryTabRef.current === 'issues');
          if (healthUiActive) {
            if (healthDebounceTimerRef.current !== null) {
              window.clearTimeout(healthDebounceTimerRef.current);
            }
            const targetId = activeId;
            healthDebounceTimerRef.current = window.setTimeout(() => {
              healthDebounceTimerRef.current = null;
              if (selectedProjectIdRef.current === targetId) {
                void runValidationAndDrift(targetId);
              }
            }, 350);
          }
        }
      },
      [silentRefreshWorkspace, runValidationAndDrift]
    ),
    onOperationsUpdated: useCallback(() => {
      if (telemetryOpenRef.current && telemetryTabRef.current === 'operations') {
        void loadOperations(operationsScopeRef.current, selectedProjectIdRef.current);
      } else {
        setHasUnreadOperations(true);
      }
    }, [loadOperations]),
  });

  useEffect(() => {
    return () => {
      if (healthDebounceTimerRef.current !== null) {
        window.clearTimeout(healthDebounceTimerRef.current);
        healthDebounceTimerRef.current = null;
      }
    };
  }, []);

  const handleSelectProject = useCallback(async (projectId: string) => {
    if (!projectId) return;
    const seq = ++requestSeqRef.current;
    setSelectedProjectId(projectId);
    setSelectedNodeId(null);
    setBlastRootNodeId(null);
    setFocusDepth(null);
    setCssSelection({ kind: 'all' });
    setValidationReport(null);
    setDriftReport(null);
    setValidationError(null);
    setIsValidationStale(false);
    setIsLoading(true);
    setError(null);

    try {
      const nextBundle = await fetchProjectRegistries(projectId);
      if (seq !== requestSeqRef.current) return;
      setBundle(nextBundle);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setError(
        err instanceof Error ? err.message : 'Failed to load project registries'
      );
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (prevProjectIdRef.current !== selectedProjectId) {
      prevProjectIdRef.current = selectedProjectId;
      if (healthDebounceTimerRef.current !== null) {
        window.clearTimeout(healthDebounceTimerRef.current);
        healthDebounceTimerRef.current = null;
      }
      validationSeqRef.current += 1;
      scanSeqRef.current += 1;
      setIsValidating(false);
      setIsScanning(false);
      setSelectedNodeId(null);
      setBlastRootNodeId(null);
      setFocusDepth(null);
      setCssSelection({ kind: 'all' });
      setValidationReport(null);
      setDriftReport(null);
      setValidationError(null);
      setIsValidationStale(false);

      if (
        selectedProjectId &&
        (lensModeRef.current === 'health' ||
          (telemetryOpenRef.current && telemetryTabRef.current === 'issues'))
      ) {
        void runValidationAndDrift(selectedProjectId);
      }
    }
  }, [selectedProjectId, runValidationAndDrift]);

  useEffect(() => {
    if (!telemetryOpen || telemetryTab !== 'operations') return;
    setHasUnreadOperations(false);
    void loadOperations(operationsScope, selectedProjectId);
  }, [telemetryOpen, telemetryTab, operationsScope, selectedProjectId, loadOperations]);

  const handleConfirmShutdown = useCallback(async () => {
    setShutdownError(null);
    setIsShuttingDown(true);
    try {
      await requestShutdown();
      setIsStopped(true);
    } catch (err) {
      setShutdownError(
        err instanceof Error ? err.message : 'Shutdown request failed'
      );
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

  useEffect(() => {
    if (
      blastRootNodeId !== null &&
      normalizedGraph &&
      !nodeLookup.has(blastRootNodeId)
    ) {
      setBlastRootNodeId(null);
    }
  }, [normalizedGraph, nodeLookup, blastRootNodeId]);

  const selectedSummary = useMemo(() => {
    if (!selectedProjectId) return null;
    return projects.find((p) => p.id === selectedProjectId) ?? null;
  }, [projects, selectedProjectId]);

  const healthTelemetry = useMemo(() => {
    if (!normalizedGraph) return EMPTY_HEALTH_TELEMETRY;
    return computeHealthTelemetry(normalizedGraph, validationReport, driftReport);
  }, [normalizedGraph, validationReport, driftReport]);

  const selectedNodeHealth = useMemo(() => {
    if (!selectedNode) return null;
    return healthTelemetry.nodeHealth.get(selectedNode.id) ?? null;
  }, [healthTelemetry, selectedNode]);

  const blastResult = useMemo(() => {
    if (!normalizedGraph || lensMode !== 'blast-radius' || !blastRootNodeId) {
      return null;
    }
    return computeBlastRadius(
      normalizedGraph.nodes,
      normalizedGraph.edges,
      blastRootNodeId,
      { direction: blastDirection, maxHops: blastMaxHops }
    );
  }, [normalizedGraph, lensMode, blastRootNodeId, blastDirection, blastMaxHops]);

  const cssAnalysis = useMemo(() => {
    if (!normalizedGraph || lensMode !== 'css-cascade') return null;
    return analyzeCssCascade(normalizedGraph);
  }, [normalizedGraph, lensMode]);

  const activeLensOverlay = useMemo<GraphLensOverlay | null>(() => {
    if (!normalizedGraph) return null;
    switch (lensMode) {
      case 'architecture':
        return null;
      case 'blast-radius':
        return buildBlastRadiusOverlay(blastResult, normalizedGraph.edges);
      case 'css-cascade':
        return cssAnalysis
          ? buildCssCascadeOverlay(normalizedGraph, cssAnalysis, cssSelection)
          : null;
      case 'health':
        return buildHealthLensOverlay(
          normalizedGraph.nodes,
          healthTelemetry.nodeHealth,
          normalizedGraph.edges
        );
    }
  }, [
    normalizedGraph,
    lensMode,
    blastResult,
    cssAnalysis,
    cssSelection,
    healthTelemetry,
  ]);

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
      if (!projectId) return;
      if ((!validationReport && !driftReport) || isValidationStale) {
        void runValidationAndDrift(projectId);
      }
    },
    [validationReport, driftReport, isValidationStale, runValidationAndDrift]
  );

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
    [telemetryOpen, telemetryTab, selectedProjectId, ensureIssuesLoaded]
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
    [selectedProjectId, ensureIssuesLoaded]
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
    projects.length > 0 && normalizedGraph !== null && error === null;

  return (
    <div className="ag-shell">
      <TopBar
        projects={projects}
        selectedProjectId={selectedProjectId}
        stats={normalizedGraph?.stats ?? null}
        isLoading={isLoading}
        isShuttingDown={isShuttingDown}
        issueCountOverride={
          normalizedGraph ? healthTelemetry.counts.totalQueue : undefined
        }
        hasErrors={
          normalizedGraph ? healthTelemetry.counts.errors > 0 : undefined
        }
        isValidating={isValidating}
        onSelectProject={(id) => void handleSelectProject(id)}
        onRefresh={() => void loadWorkspace(selectedProjectId)}
        onValidate={() => {
          if (selectedProjectId) void runValidationAndDrift(selectedProjectId);
        }}
        onOpenIssuesQueue={handleOpenIssuesQueue}
        onConfirmShutdown={() => void handleConfirmShutdown()}
      />

      {shutdownError ? (
        <div className="ag-banner-error" role="alert">
          <span>Shutdown failed: {shutdownError}</span>
          <button
            type="button"
            className="ag-btn"
            onClick={() => setShutdownError(null)}
          >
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
          hasUnreadOperations={hasUnreadOperations}
          disabled={!hasActiveGraph}
          onChangeView={setActiveView}
          onToggleInspector={() => setInspectorOpen((open) => !open)}
          onToggleTelemetry={handleToggleTelemetry}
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
            <>
              <LensBar
                lensMode={lensMode}
                onChangeLens={handleChangeLens}
                healthCounts={healthTelemetry.counts}
                isValidating={isValidating}
                isScanning={isScanning}
                isValidationStale={isValidationStale}
                onValidate={() => {
                  if (selectedProjectId) void runValidationAndDrift(selectedProjectId);
                }}
                onIncrementalScan={() => {
                  if (selectedProjectId) void runIncrementalScan(selectedProjectId);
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
                    rootNode={
                      blastRootNodeId ? (nodeLookup.get(blastRootNodeId) ?? null) : null
                    }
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
            activeProjectId={selectedProjectId}
            health={healthTelemetry}
            validationReport={validationReport}
            driftReport={driftReport}
            isValidating={isValidating}
            isScanning={isScanning}
            validationError={validationError}
            onRunValidate={() => {
              if (selectedProjectId) void runValidate(selectedProjectId);
            }}
            onRunDriftCheck={() => {
              if (selectedProjectId) void runDriftCheck(selectedProjectId);
            }}
            onRunIncrementalScan={() => {
              if (selectedProjectId) void runIncrementalScan(selectedProjectId);
            }}
            onNavigateNode={focusAndInspectNode}
            operations={operations}
            isLoadingOperations={isLoadingOperations}
            operationsError={operationsError}
            operationsScope={operationsScope}
            onChangeOperationsScope={setOperationsScope}
            onRefreshOperations={() => {
              void loadOperations(operationsScope, selectedProjectId);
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
