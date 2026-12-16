import type { ProjectRegistryBundle, ProjectSummary } from '../types/registry';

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

export function requestShutdown(): Promise<ShutdownResponse> {
  return readBridgeJson<ShutdownResponse>('/__pi/shutdown', {
    method: 'POST',
    headers: {
      'X-AG-Confirm': 'shutdown',
    },
  });
}
