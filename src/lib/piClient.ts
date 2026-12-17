import type { ProjectRegistryBundle, ProjectSummary } from '../types/registry';
import type {
  BackupCreateResult,
  BackupSnapshotSummary,
  DriftScanReport,
  OperationLogEntry,
  ReconcileReport,
  RollbackResult,
  ValidationReport,
} from '../types/telemetry';

export interface BridgeHealth {
  ok: boolean;
  piRoot: string;
  hasProjectsDir: boolean;
}

export interface ShutdownResponse {
  ok: boolean;
  message: string;
}

async function readBridgeJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    cache: 'no-store',
  });

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? ((await response.json()) as Record<string, unknown>) : null;

  if (!response.ok) {
    const serverMessage =
      payload && typeof payload.error === 'string' && payload.error.trim().length > 0
        ? payload.error
        : `Bridge request failed with HTTP ${response.status}`;
    throw new Error(serverMessage);
  }

  if (!payload) {
    throw new Error(`Unexpected non-JSON response from ${url}`);
  }

  return payload as unknown as T;
}

export function fetchBridgeHealth(): Promise<BridgeHealth> {
  return readBridgeJson<BridgeHealth>('/__pi/health');
}

export async function fetchProjects(): Promise<ProjectSummary[]> {
  const data = await readBridgeJson<{ projects: ProjectSummary[] }>('/__pi/projects');
  return Array.isArray(data.projects) ? data.projects : [];
}

export function fetchProjectRegistries(projectId: string): Promise<ProjectRegistryBundle> {
  return readBridgeJson<ProjectRegistryBundle>(
    `/__pi/projects/${encodeURIComponent(projectId)}/registries`
  );
}

export function fetchProjectValidation(projectId: string): Promise<ValidationReport> {
  return readBridgeJson<ValidationReport>(
    `/__pi/projects/${encodeURIComponent(projectId)}/validate`
  );
}

export function fetchProjectDrift(projectId: string): Promise<DriftScanReport> {
  return readBridgeJson<DriftScanReport>(
    `/__pi/projects/${encodeURIComponent(projectId)}/drift`
  );
}

export function triggerIncrementalScan(projectId: string): Promise<DriftScanReport> {
  return readBridgeJson<DriftScanReport>(
    `/__pi/projects/${encodeURIComponent(projectId)}/scan`,
    {
      method: 'POST',
      headers: {
        'X-AG-Action': 'scan',
      },
    }
  );
}

export async function fetchProjectBackups(projectId: string): Promise<BackupSnapshotSummary[]> {
  const data = await readBridgeJson<{ backups?: BackupSnapshotSummary[] }>(
    `/__pi/projects/${encodeURIComponent(projectId)}/backups`
  );
  return Array.isArray(data.backups) ? data.backups : [];
}

export function fetchBackupSnapshot(
  projectId: string,
  backupId: string
): Promise<ProjectRegistryBundle> {
  return readBridgeJson<ProjectRegistryBundle>(
    `/__pi/projects/${encodeURIComponent(projectId)}/backups/${encodeURIComponent(backupId)}`
  );
}

export function createProjectBackup(
  projectId: string,
  label?: string
): Promise<BackupCreateResult> {
  const trimmed = label?.trim();
  return readBridgeJson<BackupCreateResult>(
    `/__pi/projects/${encodeURIComponent(projectId)}/backups`,
    {
      method: 'POST',
      headers: {
        'X-AG-Action': 'backup',
        ...(trimmed ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(trimmed ? { body: JSON.stringify({ label: trimmed }) } : {}),
    }
  );
}

export function rollbackProjectToBackup(
  projectId: string,
  backupId: string
): Promise<RollbackResult> {
  return readBridgeJson<RollbackResult>(
    `/__pi/projects/${encodeURIComponent(projectId)}/rollback`,
    {
      method: 'POST',
      headers: {
        'X-AG-Action': 'rollback',
        'X-AG-Confirm': 'rollback',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ backupId }),
    }
  );
}

export function fetchReconcilePreview(projectId: string): Promise<ReconcileReport> {
  return readBridgeJson<ReconcileReport>(
    `/__pi/projects/${encodeURIComponent(projectId)}/reconcile`
  );
}

export function applyProjectReconcile(
  projectId: string,
  options?: { pruneMissing?: boolean }
): Promise<ReconcileReport> {
  return readBridgeJson<ReconcileReport>(
    `/__pi/projects/${encodeURIComponent(projectId)}/reconcile`,
    {
      method: 'POST',
      headers: {
        'X-AG-Action': 'reconcile',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pruneMissing: Boolean(options?.pruneMissing) }),
    }
  );
}

export async function fetchOperationsLog(options?: {
  projectId?: string;
  limit?: number;
}): Promise<OperationLogEntry[]> {
  const params = new URLSearchParams();
  if (options?.projectId && options.projectId.trim().length > 0) {
    params.set('project', options.projectId.trim());
  }
  if (
    typeof options?.limit === 'number' &&
    Number.isFinite(options.limit) &&
    options.limit > 0
  ) {
    params.set('limit', String(Math.floor(options.limit)));
  }

  const query = params.toString();
  const url = query ? `/__pi/operations?${query}` : '/__pi/operations';
  const data = await readBridgeJson<{ operations?: OperationLogEntry[] }>(url);
  return Array.isArray(data.operations) ? data.operations : [];
}

export function requestShutdown(): Promise<ShutdownResponse> {
  return readBridgeJson<ShutdownResponse>('/__pi/shutdown', {
    method: 'POST',
    headers: {
      'X-AG-Confirm': 'shutdown',
    },
  });
}
