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
  applyProjectReconcile,
  createProjectBackup,
  fetchBackupSnapshot,
  fetchBridgeHealth,
  fetchOperationsLog,
  fetchProjectBackups,
  fetchProjectDrift,
  fetchProjectRegistries,
  fetchProjects,
  fetchProjectValidation,
  fetchReconcilePreview,
  requestShutdown,
  rollbackProjectToBackup,
  triggerIncrementalScan,
} from './lib/piClient';
import type { ImportedRegistryResult } from './lib/registryPortability';
import type {
  GraphNode,
  NodeCategory,
  ProjectRegistryBundle,
  ProjectSummary,
} from './types/registry';
import type {
  BackupSnapshotSummary,
  DriftScanReport,
  GraphLensMode,
  GraphLensOverlay,
  OperationLogEntry,
  PiRegistryChangedPayload,
  ReconcileReport,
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

function pickLatestBackupId(
  items: BackupSnapshotSummary[],
  preferredId?: string | null
): string | null {
  if (items.length === 0) return null;
  if (preferredId && items.some((item) => item.id === preferredId)) {
    return preferredId;
  }
  const sorted = [...items].sort((a, b) => {
    const aMs = Date.parse(a.createdAt);
    const bMs = Date.parse(b.createdAt);
    const aValid = !Number.isNaN(aMs);
    const bValid = !Number.isNaN(bMs);
    if (aValid && bValid && bMs !== aMs) {
      return bMs - aMs;
    }
    return b.id.localeCompare(a.id);
  });
  return sorted[0]?.id ?? null;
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

  const [backups, setBackups] = useState<BackupSnapshotSummary[]>([]);
  const [selectedBackupId, setSelectedBackupId] = useState<string | null>(null);
  const [selectedSnapshotBundle, setSelectedSnapshotBundle] =
    useState<ProjectRegistryBundle | null>(null);
  const [isLoadingBackups, setIsLoadingBackups] = useState(false);
  const [isLoadingSnapshot, setIsLoadingSnapshot] = useState(false);
  const [isCreatingBackup, setIsCreatingBackup] = useState(false);
  const [isRollingBack, setIsRollingBack] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [reconcileReport, setReconcileReport] = useState<ReconcileReport | null>(null);
  const [isRunningReconcile, setIsRunningReconcile] = useState(false);
  const [importedSnapshot, setImportedSnapshot] =
    useState<ImportedRegistryResult | null>(null);

  const requestSeqRef = useRef(0);
  const silentRefreshSeqRef = useRef(0);
  const validationSeqRef = useRef(0);
  const scanSeqRef = useRef(0);
  const opsSeqRef = useRef(0);
  const backupsSeqRef = useRef(0);
  const snapshotSeqRef = useRef(0);
  const reconcileSeqRef = useRef(0);

  const prevProjectIdRef = useRef<string | null>(null);
  const canvasRef = useRef<GraphCanvasHandle | null>(null);
  const pendingFocusNodeIdRef = useRef<string | null>(null);
  const healthDebounceTimerRef = useRef<number | null>(null);

  const selectedProjectIdRef = useRef(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;

  const selectedBackupIdRef = useRef(selectedBackupId);
  selectedBackupIdRef.current = selectedBackupId;

  const importedSnapshotRef = useRef(importedSnapshot);
  importedSnapshotRef.current = importedSnapshot;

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

  const loadBackupSnapshot = useCallback(
    async (projectId: string, backup: BackupSnapshotSummary | null) => {
      const seq = ++snapshotSeqRef.current;
      if (!projectId || !backup || !backup.isComplete) {
        setSelectedSnapshotBundle(null);
        setIsLoadingSnapshot(false);
        return;
      }

      setIsLoadingSnapshot(true);
      try {
        const snapBundle = await fetchBackupSnapshot(projectId, backup.id);
        if (
          seq !== snapshotSeqRef.current ||
          selectedProjectIdRef.current !== projectId ||
          selectedBackupIdRef.current !== backup.id
        ) {
          return;
        }
        setSelectedSnapshotBundle(snapBundle);
      } catch (err) {
        if (
          seq !== snapshotSeqRef.current ||
          selectedProjectIdRef.current !== projectId
        ) {
          return;
        }
        setSelectedSnapshotBundle(null);
        setBackupError(
          err instanceof Error ? err.message : 'Failed to load backup snapshot'
        );
      } finally {
        if (seq === snapshotSeqRef.current) {
          setIsLoadingSnapshot(false);
        }
      }
    },
    []
  );

  const loadBackups = useCallback(
    async (projectId: string, preferredBackupId?: string | null) => {
      const seq = ++backupsSeqRef.current;
      setIsLoadingBackups(true);
      setBackupError(null);

      try {
        const list = await fetchProjectBackups(projectId);
        if (
          seq !== backupsSeqRef.current ||
          selectedProjectIdRef.current !== projectId
        ) {
          return;
        }
        setBackups(list);

        const nextBackupId = pickLatestBackupId(
          list,
          preferredBackupId ?? selectedBackupIdRef.current
        );
        selectedBackupIdRef.current = nextBackupId;
        setSelectedBackupId(nextBackupId);

        const target =
          nextBackupId !== null
            ? (list.find((item) => item.id === nextBackupId) ?? null)
            : null;
        await loadBackupSnapshot(projectId, target);
      } catch (err) {
        if (
          seq !== backupsSeqRef.current ||
          selectedProjectIdRef.current !== projectId
        ) {
          return;
        }
        setBackupError(
          err instanceof Error ? err.message : 'Failed to list backup snapshots'
        );
      } finally {
        if (seq === backupsSeqRef.current) {
          setIsLoadingBackups(false);
        }
      }
    },
    [loadBackupSnapshot]
  );

  const handleSelectBackup = useCallback(
    (backupId: string) => {
      const projectId = selectedProjectIdRef.current;
      selectedBackupIdRef.current = backupId;
      setSelectedBackupId(backupId);
      setBackupError(null);
      if (!projectId) {
        setSelectedSnapshotBundle(null);
        return;
      }
      const target = backups.find((item) => item.id === backupId) ?? null;
      void loadBackupSnapshot(projectId, target);
    },
    [backups, loadBackupSnapshot]
  );

  const handleCreateBackup = useCallback(
    async (label: string) => {
      const projectId = selectedProjectIdRef.current;
      if (!projectId || importedSnapshotRef.current) return;

      setIsCreatingBackup(true);
      setBackupError(null);
      try {
        const result = await createProjectBackup(projectId, label);
        if (selectedProjectIdRef.current !== projectId) return;
        await loadBackups(projectId, result.backupId);
        if (telemetryOpenRef.current && telemetryTabRef.current === 'operations') {
          void loadOperations(operationsScopeRef.current, projectId);
        }
      } catch (err) {
        if (selectedProjectIdRef.current === projectId) {
          setBackupError(
            err instanceof Error ? err.message : 'Failed to create backup snapshot'
          );
        }
      } finally {
        setIsCreatingBackup(false);
      }
    },
    [loadBackups, loadOperations]
  );

  const handleConfirmRollback = useCallback(
    async (backupId: string) => {
      const projectId = selectedProjectIdRef.current;
      if (!projectId || importedSnapshotRef.current) return;

      setIsRollingBack(true);
      setBackupError(null);
      try {
        await rollbackProjectToBackup(projectId, backupId);
        if (selectedProjectIdRef.current !== projectId) return;
        await silentRefreshWorkspace([projectId]);
        if (selectedProjectIdRef.current !== projectId) return;
        await Promise.allSettled([
          runValidationAndDrift(projectId),
          loadBackups(projectId, backupId),
        ]);
        if (telemetryOpenRef.current && telemetryTabRef.current === 'operations') {
          void loadOperations(operationsScopeRef.current, projectId);
        }
      } catch (err) {
        if (selectedProjectIdRef.current === projectId) {
          setBackupError(
            err instanceof Error
              ? err.message
              : 'Failed to roll back to backup snapshot'
          );
        }
      } finally {
        setIsRollingBack(false);
      }
    },
    [silentRefreshWorkspace, runValidationAndDrift, loadBackups, loadOperations]
  );

  const handlePreviewReconcile = useCallback(async () => {
    const projectId = selectedProjectIdRef.current;
    if (!projectId) return;

    const seq = ++reconcileSeqRef.current;
    setIsRunningReconcile(true);
    setBackupError(null);
    try {
      const report = await fetchReconcilePreview(projectId);
      if (
        seq !== reconcileSeqRef.current ||
        selectedProjectIdRef.current !== projectId
      ) {
        return;
      }
      setReconcileReport(report);
    } catch (err) {
      if (
        seq === reconcileSeqRef.current &&
        selectedProjectIdRef.current === projectId
      ) {
        setBackupError(
          err instanceof Error ? err.message : 'Reconcile dry-run preview failed'
        );
      }
    } finally {
      if (seq === reconcileSeqRef.current) {
        setIsRunningReconcile(false);
      }
    }
  }, []);

  const handleApplyReconcile = useCallback(
    async (pruneMissing: boolean) => {
      const projectId = selectedProjectIdRef.current;
      if (!projectId || importedSnapshotRef.current) return;

      const seq = ++reconcileSeqRef.current;
      setIsRunningReconcile(true);
      setBackupError(null);
      try {
        const report = await applyProjectReconcile(projectId, { pruneMissing });
        if (
          seq !== reconcileSeqRef.current ||
          selectedProjectIdRef.current !== projectId
        ) {
          return;
        }
        setReconcileReport(report);
        await silentRefreshWorkspace([projectId]);
        if (selectedProjectIdRef.current !== projectId) return;
        await Promise.allSettled([
          runValidationAndDrift(projectId),
          loadBackups(projectId),
        ]);
        if (telemetryOpenRef.current && telemetryTabRef.current === 'operations') {
          void loadOperations(operationsScopeRef.current, projectId);
        }
      } catch (err) {
        if (
          seq === reconcileSeqRef.current &&
          selectedProjectIdRef.current === projectId
        ) {
          setBackupError(
            err instanceof Error ? err.message : 'Reconcile apply failed'
          );
        }
      } finally {
        if (seq === reconcileSeqRef.current) {
          setIsRunningReconcile(false);
        }
      }
    },
    [silentRefreshWorkspace, runValidationAndDrift, loadBackups, loadOperations]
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
          if (importedSnapshotRef.current !== null) {
            return;
          }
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
              if (
                selectedProjectIdRef.current === targetId &&
                importedSnapshotRef.current === null
              ) {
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
    if (!projectId || importedSnapshotRef.current) return;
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
      backupsSeqRef.current += 1;
      snapshotSeqRef.current += 1;
      reconcileSeqRef.current += 1;
      selectedBackupIdRef.current = null;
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
      setBackups([]);
      setSelectedBackupId(null);
      setSelectedSnapshotBundle(null);
      setIsLoadingBackups(false);
      setIsLoadingSnapshot(false);
      setIsCreatingBackup(false);
      setIsRollingBack(false);
      setBackupError(null);
      setReconcileReport(null);
      setIsRunningReconcile(false);

      if (
        selectedProjectId &&
        importedSnapshotRef.current === null &&
        (lensModeRef.current === 'health' ||
          (telemetryOpenRef.current && telemetryTabRef.current === 'issues'))
      ) {
        void runValidationAndDrift(selectedProjectId);
      }
    }
  }, [selectedProjectId, runValidationAndDrift]);

  useEffect(() => {
    if (activeView === 'backups' && selectedProjectId && !importedSnapshot) {
      void loadBackups(selectedProjectId);
    }
  }, [activeView, selectedProjectId, importedSnapshot, loadBackups]);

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

  const isSnapshotMode = importedSnapshot !== null;
  const activeBundle = importedSnapshot ? importedSnapshot.bundle : bundle;
  const importedSnapshotName = importedSnapshot
    ? importedSnapshot.bundle.project_info.name || importedSnapshot.bundle.project_info.id
    : null;

  const normalizedGraph = useMemo(() => {
    if (!activeBundle) return null;
    return normalizeProjectRegistries(activeBundle);
  }, [activeBundle]);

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

  const activeSummary = useMemo<ProjectSummary | null>(() => {
    if (importedSnapshot) {
      const snap = importedSnapshot.bundle;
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
    return selectedSummary;
  }, [importedSnapshot, selectedSummary]);

  const activeValidationReport = isSnapshotMode ? null : validationReport;
  const activeDriftReport = isSnapshotMode ? null : driftReport;

  const healthTelemetry = useMemo(() => {
    if (!normalizedGraph) return EMPTY_HEALTH_TELEMETRY;
    return computeHealthTelemetry(
      normalizedGraph,
      activeValidationReport,
      activeDriftReport
    );
  }, [normalizedGraph, activeValidationReport, activeDriftReport]);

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
      if (!projectId || importedSnapshotRef.current !== null) return;
      if ((!validationReport && !driftReport) || isValidationStale) {
        void runValidationAndDrift(projectId);
      }
    },
    [validationReport, driftReport, isValidationStale, runValidationAndDrift]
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
    normalizedGraph !== null && (isSnapshotMode || (projects.length > 0 && error === null));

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
        importedSnapshotName={importedSnapshotName}
        onExitSnapshot={handleExitSnapshot}
        onSelectProject={(id) => void handleSelectProject(id)}
        onRefresh={() => {
          if (!isSnapshotMode) {
            void loadWorkspace(selectedProjectId);
          }
        }}
        onValidate={() => {
          if (!isSnapshotMode && selectedProjectId) {
            void runValidationAndDrift(selectedProjectId);
          }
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
              backups={backups}
              selectedBackupId={selectedBackupId}
              selectedSnapshotBundle={selectedSnapshotBundle}
              isLoadingBackups={isLoadingBackups}
              isLoadingSnapshot={isLoadingSnapshot}
              isCreatingBackup={isCreatingBackup}
              isRollingBack={isRollingBack}
              reconcileReport={reconcileReport}
              isRunningReconcile={isRunningReconcile}
              errorMessage={backupError}
              isSnapshotReadOnly={isSnapshotMode}
              onRefreshBackups={() => {
                if (selectedProjectId) void loadBackups(selectedProjectId);
              }}
              onSelectBackup={handleSelectBackup}
              onCreateBackup={handleCreateBackup}
              onConfirmRollback={handleConfirmRollback}
              onPreviewReconcile={() => void handlePreviewReconcile()}
              onApplyReconcile={(pruneMissing) =>
                void handleApplyReconcile(pruneMissing)
              }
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
                isValidating={isValidating}
                isScanning={isScanning}
                isValidationStale={isSnapshotMode ? false : isValidationStale}
                onValidate={() => {
                  if (!isSnapshotMode && selectedProjectId) {
                    void runValidationAndDrift(selectedProjectId);
                  }
                }}
                onIncrementalScan={() => {
                  if (!isSnapshotMode && selectedProjectId) {
                    void runIncrementalScan(selectedProjectId);
                  }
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
            activeProjectId={isSnapshotMode ? null : selectedProjectId}
            health={healthTelemetry}
            validationReport={activeValidationReport}
            driftReport={activeDriftReport}
            isValidating={isValidating}
            isScanning={isScanning}
            validationError={isSnapshotMode ? null : validationError}
            onRunValidate={() => {
              if (!isSnapshotMode && selectedProjectId) {
                void runValidate(selectedProjectId);
              }
            }}
            onRunDriftCheck={() => {
              if (!isSnapshotMode && selectedProjectId) {
                void runDriftCheck(selectedProjectId);
              }
            }}
            onRunIncrementalScan={() => {
              if (!isSnapshotMode && selectedProjectId) {
                void runIncrementalScan(selectedProjectId);
              }
            }}
            onOpenReconcile={() => setActiveView('backups')}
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
