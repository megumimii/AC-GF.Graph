import fs from 'node:fs/promises';
import path from 'node:path';
import type { ViteDevServer } from 'vite';
import type {
  PiOperationsUpdatedPayload,
  PiRegistryChangedPayload,
} from '../src/types/telemetry';

export const PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export const CANONICAL_REGISTRY_FILES = [
  'project_info.json',
  'pages.json',
  'components.json',
  'functionalities.json',
  'stylesheets.json',
  'assets.json',
] as const;

const IS_WINDOWS = process.platform === 'win32';
const DEFAULT_WATCH_DEBOUNCE_MS = 180;

const CANONICAL_FILE_MAP = new Map<string, string>(
  CANONICAL_REGISTRY_FILES.map((name) => [IS_WINDOWS ? name.toLowerCase() : name, name])
);

export interface PiWatcherOptions {
  watchDebounceMs?: number;
}

export interface PiWatcherController {
  ensureWatching: () => Promise<void>;
  dispose: () => void;
}

function normalizePathForCompare(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  return IS_WINDOWS ? resolved.toLowerCase() : resolved;
}

/**
 * Attaches a filtered Vite filesystem watcher over ProjectIntelligence canonical
 * registry JSON files and backups/operations.log, emitting debounced custom WS events.
 */
export function setupPiWatcher(
  server: ViteDevServer,
  resolveRoot: () => string,
  options: PiWatcherOptions = {}
): PiWatcherController {
  const rawDebounce = options.watchDebounceMs ?? DEFAULT_WATCH_DEBOUNCE_MS;
  const debounceMs = Number.isFinite(rawDebounce) && rawDebounce >= 0 ? rawDebounce : DEFAULT_WATCH_DEBOUNCE_MS;

  const watchedTargets = new Set<string>();
  const pendingProjects = new Set<string>();
  const pendingFiles = new Set<string>();

  let registryTimer: ReturnType<typeof setTimeout> | null = null;
  let operationsTimer: ReturnType<typeof setTimeout> | null = null;
  let ensurePromise: Promise<void> | null = null;
  let disposed = false;

  const flushRegistryChanges = () => {
    registryTimer = null;
    if (disposed || pendingProjects.size === 0 || pendingFiles.size === 0) {
      pendingProjects.clear();
      pendingFiles.clear();
      return;
    }

    const payload: PiRegistryChangedPayload = {
      projectIds: Array.from(pendingProjects).sort(),
      files: Array.from(pendingFiles).sort(),
      timestamp: new Date().toISOString(),
    };
    pendingProjects.clear();
    pendingFiles.clear();
    server.ws.send('pi:registry-changed', payload);
  };

  const flushOperationsUpdate = () => {
    operationsTimer = null;
    if (disposed) return;

    const payload: PiOperationsUpdatedPayload = {
      timestamp: new Date().toISOString(),
    };
    server.ws.send('pi:operations-updated', payload);
  };

  const scheduleRegistryEmit = () => {
    if (disposed) return;
    if (registryTimer !== null) {
      clearTimeout(registryTimer);
    }
    registryTimer = setTimeout(flushRegistryChanges, debounceMs);
  };

  const scheduleOperationsEmit = () => {
    if (disposed) return;
    if (operationsTimer !== null) {
      clearTimeout(operationsTimer);
    }
    operationsTimer = setTimeout(flushOperationsUpdate, debounceMs);
  };

  const handleWatchEvent = (kind: 'add' | 'change' | 'unlink', rawFilePath: string) => {
    if (disposed) return;

    const piRoot = path.resolve(resolveRoot());
    const projectsRoot = path.join(piRoot, 'Project');
    const backupsRoot = path.join(piRoot, 'backups');
    const operationsLogPath = path.join(backupsRoot, 'operations.log');

    const resolvedFile = path.resolve(rawFilePath);
    const comparableFile = normalizePathForCompare(resolvedFile);
    const comparableProjectsRoot = normalizePathForCompare(projectsRoot);
    const projectsPrefix = comparableProjectsRoot.endsWith(path.sep)
      ? comparableProjectsRoot
      : `${comparableProjectsRoot}${path.sep}`;

    if (comparableFile.startsWith(projectsPrefix)) {
      const relative = path.relative(projectsRoot, resolvedFile);
      const segments = relative.split(path.sep).filter(Boolean);
      if (segments.length !== 2) {
        return;
      }

      const [projectId, filename] = segments;
      if (!PROJECT_ID_PATTERN.test(projectId) || projectId === '.' || projectId === '..') {
        return;
      }

      const canonicalName = CANONICAL_FILE_MAP.get(IS_WINDOWS ? filename.toLowerCase() : filename);
      if (!canonicalName) {
        return;
      }

      pendingProjects.add(projectId);
      pendingFiles.add(canonicalName);
      scheduleRegistryEmit();
      return;
    }

    if (kind !== 'unlink' && comparableFile === normalizePathForCompare(operationsLogPath)) {
      scheduleOperationsEmit();
    }
  };

  const onAdd = (filePath: string) => handleWatchEvent('add', filePath);
  const onChange = (filePath: string) => handleWatchEvent('change', filePath);
  const onUnlink = (filePath: string) => handleWatchEvent('unlink', filePath);

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (registryTimer !== null) {
      clearTimeout(registryTimer);
      registryTimer = null;
    }
    if (operationsTimer !== null) {
      clearTimeout(operationsTimer);
      operationsTimer = null;
    }
    pendingProjects.clear();
    pendingFiles.clear();
    server.watcher.off('add', onAdd);
    server.watcher.off('change', onChange);
    server.watcher.off('unlink', onUnlink);
    server.watcher.off('close', dispose);
    server.httpServer?.off('close', dispose);
  };

  server.watcher.on('add', onAdd);
  server.watcher.on('change', onChange);
  server.watcher.on('unlink', onUnlink);
  server.watcher.once('close', dispose);
  server.httpServer?.once('close', dispose);

  const ensureWatching = async (): Promise<void> => {
    if (disposed) return;
    if (ensurePromise) {
      return ensurePromise;
    }

    ensurePromise = (async () => {
      const piRoot = path.resolve(resolveRoot());
      const rootStat = await fs.stat(piRoot).catch(() => null);
      if (disposed || !rootStat || !rootStat.isDirectory()) {
        return;
      }

      const projectsRoot = path.join(piRoot, 'Project');
      const backupsRoot = path.join(piRoot, 'backups');
      const newTargets: string[] = [];

      for (const target of [projectsRoot, backupsRoot]) {
        const key = normalizePathForCompare(target);
        if (!watchedTargets.has(key)) {
          watchedTargets.add(key);
          newTargets.push(target);
        }
      }

      if (newTargets.length > 0 && !disposed) {
        server.watcher.add(newTargets);
      }
    })().finally(() => {
      ensurePromise = null;
    });

    return ensurePromise;
  };

  return {
    ensureWatching,
    dispose,
  };
}
