import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchOperationsLog,
  fetchProjectDrift,
  fetchProjectValidation,
  triggerIncrementalScan,
} from '../lib/piClient';
import type {
  DriftScanReport,
  GraphLensMode,
  OperationLogEntry,
  ValidationReport,
} from '../types/telemetry';
import type { TelemetryTab } from '../components/TelemetryDrawer';

export interface UsePiHealthOptions {
  selectedProjectId: string | null;
  isSnapshotMode: boolean;
  lensMode: GraphLensMode;
  telemetryOpen: boolean;
  telemetryTab: TelemetryTab;
  silentRefreshWorkspace: (changedProjectIds?: string[]) => Promise<void>;
}

export function usePiHealth(options: UsePiHealthOptions) {
  const {
    selectedProjectId,
    isSnapshotMode,
    lensMode,
    telemetryOpen,
    telemetryTab,
    silentRefreshWorkspace,
  } = options;

  const [validationReport, setValidationReport] = useState<ValidationReport | null>(null);
  const [driftReport, setDriftReport] = useState<DriftScanReport | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isValidationStale, setIsValidationStale] = useState(false);

  const [operations, setOperations] = useState<OperationLogEntry[]>([]);
  const [isLoadingOperations, setIsLoadingOperations] = useState(false);
  const [operationsError, setOperationsError] = useState<string | null>(null);
  const [operationsScope, setOperationsScope] = useState<'project' | 'all'>('project');
  const [hasUnreadOperations, setHasUnreadOperations] = useState(false);

  const validationSeqRef = useRef(0);
  const scanSeqRef = useRef(0);
  const opsSeqRef = useRef(0);
  const healthDebounceTimerRef = useRef<number | null>(null);

  const selectedProjectIdRef = useRef(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;

  const isSnapshotModeRef = useRef(isSnapshotMode);
  isSnapshotModeRef.current = isSnapshotMode;

  const lensModeRef = useRef(lensMode);
  lensModeRef.current = lensMode;

  const telemetryOpenRef = useRef(telemetryOpen);
  telemetryOpenRef.current = telemetryOpen;

  const telemetryTabRef = useRef(telemetryTab);
  telemetryTabRef.current = telemetryTab;

  const operationsScopeRef = useRef(operationsScope);
  operationsScopeRef.current = operationsScope;

  useEffect(() => {
    return () => {
      if (healthDebounceTimerRef.current !== null) {
        window.clearTimeout(healthDebounceTimerRef.current);
        healthDebounceTimerRef.current = null;
      }
    };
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

  const runSingleCheck = useCallback(
    async <T,>(
      projectId: string,
      fetcher: (id: string) => Promise<T>,
      applyResult: (result: T) => void,
      fallbackError: string
    ) => {
      const seq = ++validationSeqRef.current;
      setIsValidating(true);
      setValidationError(null);

      try {
        const report = await fetcher(projectId);
        if (
          seq !== validationSeqRef.current ||
          selectedProjectIdRef.current !== projectId
        ) {
          return;
        }
        applyResult(report);
        setIsValidationStale(false);
      } catch (err) {
        if (
          seq !== validationSeqRef.current ||
          selectedProjectIdRef.current !== projectId
        ) {
          return;
        }
        setValidationError(err instanceof Error ? err.message : fallbackError);
      } finally {
        if (seq === validationSeqRef.current) {
          setIsValidating(false);
        }
      }
    },
    []
  );

  const runValidate = useCallback(
    (projectId: string) =>
      runSingleCheck(
        projectId,
        fetchProjectValidation,
        setValidationReport,
        'Registry validation failed'
      ),
    [runSingleCheck]
  );

  const runDriftCheck = useCallback(
    (projectId: string) =>
      runSingleCheck(
        projectId,
        fetchProjectDrift,
        setDriftReport,
        'Source drift scan failed'
      ),
    [runSingleCheck]
  );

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

  const refreshOperationsIfOpen = useCallback(
    (projectId: string | null) => {
      if (telemetryOpenRef.current && telemetryTabRef.current === 'operations') {
        void loadOperations(operationsScopeRef.current, projectId);
      }
    },
    [loadOperations]
  );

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
        if (seq !== scanSeqRef.current || selectedProjectIdRef.current !== projectId) {
          return;
        }
        setDriftReport(report);
        await silentRefreshWorkspace([projectId]);
        if (seq !== scanSeqRef.current || selectedProjectIdRef.current !== projectId) {
          return;
        }
        await runValidationAndDrift(projectId);
        refreshOperationsIfOpen(projectId);
      } catch (err) {
        if (seq !== scanSeqRef.current || selectedProjectIdRef.current !== projectId) {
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
    [silentRefreshWorkspace, runValidationAndDrift, refreshOperationsIfOpen]
  );

  const resetHealthState = useCallback(() => {
    if (healthDebounceTimerRef.current !== null) {
      window.clearTimeout(healthDebounceTimerRef.current);
      healthDebounceTimerRef.current = null;
    }
    validationSeqRef.current += 1;
    scanSeqRef.current += 1;
    setIsValidating(false);
    setIsScanning(false);
    setValidationReport(null);
    setDriftReport(null);
    setValidationError(null);
    setIsValidationStale(false);
  }, []);

  const handleRegistryChangedHealth = useCallback(
    (changedProjectIds: string[]) => {
      const activeId = selectedProjectIdRef.current;
      const touchesActive = Boolean(
        activeId &&
          (changedProjectIds.length === 0 || changedProjectIds.includes(activeId))
      );

      if (!touchesActive || !activeId) return;

      setIsValidationStale(true);
      if (isSnapshotModeRef.current) return;

      const healthUiActive =
        lensModeRef.current === 'health' ||
        (telemetryOpenRef.current && telemetryTabRef.current === 'issues');
      if (!healthUiActive) return;

      if (healthDebounceTimerRef.current !== null) {
        window.clearTimeout(healthDebounceTimerRef.current);
      }
      const targetId = activeId;
      healthDebounceTimerRef.current = window.setTimeout(() => {
        healthDebounceTimerRef.current = null;
        if (selectedProjectIdRef.current === targetId && !isSnapshotModeRef.current) {
          void runValidationAndDrift(targetId);
        }
      }, 350);
    },
    [runValidationAndDrift]
  );

  const handleOperationsUpdated = useCallback(() => {
    if (telemetryOpenRef.current && telemetryTabRef.current === 'operations') {
      void loadOperations(operationsScopeRef.current, selectedProjectIdRef.current);
    } else {
      setHasUnreadOperations(true);
    }
  }, [loadOperations]);

  useEffect(() => {
    if (!telemetryOpen || telemetryTab !== 'operations') return;
    setHasUnreadOperations(false);
    void loadOperations(operationsScope, selectedProjectId);
  }, [telemetryOpen, telemetryTab, operationsScope, selectedProjectId, loadOperations]);

  return {
    validationReport,
    driftReport,
    isValidating,
    isScanning,
    validationError,
    isValidationStale,
    operations,
    isLoadingOperations,
    operationsError,
    operationsScope,
    setOperationsScope,
    hasUnreadOperations,
    setHasUnreadOperations,
    loadOperations,
    runValidate,
    runDriftCheck,
    runValidationAndDrift,
    runIncrementalScan,
    resetHealthState,
    handleRegistryChangedHealth,
    handleOperationsUpdated,
    refreshOperationsIfOpen,
  };
}
