import { useCallback, useEffect, useRef, useState } from 'react';
import type { WorkbenchView } from '../components/SideRail';
import {
  applyProjectReconcile,
  createProjectBackup,
  fetchBackupSnapshot,
  fetchProjectBackups,
  fetchReconcilePreview,
  rollbackProjectToBackup,
} from '../lib/piClient';
import type { ProjectRegistryBundle } from '../types/registry';
import type { BackupSnapshotSummary, ReconcileReport } from '../types/telemetry';

export interface UsePiBackupsOptions {
  activeView: WorkbenchView;
  selectedProjectId: string | null;
  isSnapshotMode: boolean;
  silentRefreshWorkspace: (changedProjectIds?: string[]) => Promise<void>;
  runValidationAndDrift: (projectId: string) => Promise<void>;
  onOperationCompleted?: (projectId: string) => void;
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

export function usePiBackups(options: UsePiBackupsOptions) {
  const {
    activeView,
    selectedProjectId,
    isSnapshotMode,
    silentRefreshWorkspace,
    runValidationAndDrift,
    onOperationCompleted,
  } = options;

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

  const backupsSeqRef = useRef(0);
  const snapshotSeqRef = useRef(0);
  const reconcileSeqRef = useRef(0);
  const selectedBackupIdRef = useRef<string | null>(null);

  const selectedProjectIdRef = useRef(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;

  const isSnapshotModeRef = useRef(isSnapshotMode);
  isSnapshotModeRef.current = isSnapshotMode;

  const backupsRef = useRef(backups);
  backupsRef.current = backups;

  const onOperationCompletedRef = useRef(onOperationCompleted);
  onOperationCompletedRef.current = onOperationCompleted;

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
        if (seq !== backupsSeqRef.current || selectedProjectIdRef.current !== projectId) {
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
        if (seq !== backupsSeqRef.current || selectedProjectIdRef.current !== projectId) {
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

  const selectBackup = useCallback(
    (backupId: string) => {
      const projectId = selectedProjectIdRef.current;
      selectedBackupIdRef.current = backupId;
      setSelectedBackupId(backupId);
      setBackupError(null);
      if (!projectId) {
        setSelectedSnapshotBundle(null);
        return;
      }
      const target = backupsRef.current.find((item) => item.id === backupId) ?? null;
      void loadBackupSnapshot(projectId, target);
    },
    [loadBackupSnapshot]
  );

  const createBackup = useCallback(
    async (label: string) => {
      const projectId = selectedProjectIdRef.current;
      if (!projectId || isSnapshotModeRef.current) return;

      setIsCreatingBackup(true);
      setBackupError(null);
      try {
        const result = await createProjectBackup(projectId, label);
        if (selectedProjectIdRef.current !== projectId) return;
        await loadBackups(projectId, result.backupId);
        onOperationCompletedRef.current?.(projectId);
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
    [loadBackups]
  );

  const confirmRollback = useCallback(
    async (backupId: string) => {
      const projectId = selectedProjectIdRef.current;
      if (!projectId || isSnapshotModeRef.current) return;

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
        onOperationCompletedRef.current?.(projectId);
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
    [silentRefreshWorkspace, runValidationAndDrift, loadBackups]
  );

  const previewReconcile = useCallback(async () => {
    const projectId = selectedProjectIdRef.current;
    if (!projectId) return;

    const seq = ++reconcileSeqRef.current;
    setIsRunningReconcile(true);
    setBackupError(null);
    try {
      const report = await fetchReconcilePreview(projectId);
      if (seq !== reconcileSeqRef.current || selectedProjectIdRef.current !== projectId) {
        return;
      }
      setReconcileReport(report);
    } catch (err) {
      if (seq === reconcileSeqRef.current && selectedProjectIdRef.current === projectId) {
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

  const applyReconcile = useCallback(
    async (pruneMissing: boolean) => {
      const projectId = selectedProjectIdRef.current;
      if (!projectId || isSnapshotModeRef.current) return;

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
        onOperationCompletedRef.current?.(projectId);
      } catch (err) {
        if (seq === reconcileSeqRef.current && selectedProjectIdRef.current === projectId) {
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
    [silentRefreshWorkspace, runValidationAndDrift, loadBackups]
  );

  const resetBackupState = useCallback(() => {
    backupsSeqRef.current += 1;
    snapshotSeqRef.current += 1;
    reconcileSeqRef.current += 1;
    selectedBackupIdRef.current = null;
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
  }, []);

  useEffect(() => {
    if (activeView === 'backups' && selectedProjectId && !isSnapshotMode) {
      void loadBackups(selectedProjectId);
    }
  }, [activeView, selectedProjectId, isSnapshotMode, loadBackups]);

  return {
    backups,
    selectedBackupId,
    selectedSnapshotBundle,
    isLoadingBackups,
    isLoadingSnapshot,
    isCreatingBackup,
    isRollingBack,
    backupError,
    reconcileReport,
    isRunningReconcile,
    loadBackups,
    selectBackup,
    createBackup,
    confirmRollback,
    previewReconcile,
    applyReconcile,
    resetBackupState,
  };
}
