import type { ProjectRegistryBundle, ProjectSummary } from '../types/registry';
import type {
  DriftScanReport,
  OperationLogEntry,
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
