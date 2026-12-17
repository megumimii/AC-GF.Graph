import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';
import type {
  CollectionCategory,
  CollectionRegistry,
  ProjectInfo,
  ProjectRecordCounts,
  ProjectRegistryBundle,
  ProjectSummary,
} from '../src/types/registry';
import {
  PiScriptError,
  type PiProcessRunner,
  type PiScriptConfig,
  createProjectBackup,
  listProjectBackups,
  readOperationsLog,
  resolveSafeBackupDir,
  runDriftScan,
  runIncrementalScan,
  runProjectRollback,
  runReconcileApply,
  runReconcileDryRun,
  runValidation,
  validateBackupId,
} from './piScripts';
import { PROJECT_ID_PATTERN, setupPiWatcher } from './piWatcher';

export interface PiBridgePluginOptions {
  piRoot?: string;
  onShutdown?: () => void;
  watchDebounceMs?: number;
  pythonExecutable?: string;
  scriptsDir?: string;
  scriptRunner?: PiProcessRunner;
}

const COLLECTION_CATEGORIES: readonly CollectionCategory[] = [
  'pages',
  'components',
  'functionalities',
  'stylesheets',
  'assets',
];

const MAX_BODY_BYTES = 16 * 1024;

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function resolvePiRoot(explicitRoot?: string): string {
  return path.resolve(
    explicitRoot ??
      process.env.PI_DATA_DIR ??
      path.join(os.homedir(), '.gemini', 'config', 'skills', 'ProjectIntelligence')
  );
}

function isLocalhostHost(hostHeader: string | string[] | undefined): boolean {
  const raw = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
  if (!raw) return false;
  const trimmed = raw.trim().toLowerCase();
  const hostname = trimmed.startsWith('[')
    ? trimmed.replace(/^\[([^\]]+)\](?::\d+)?$/, '$1')
    : trimmed.replace(/:\d+$/, '');
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
}

function resolveSafeProjectDir(projectsRoot: string, rawProjectId: string): string | null {
  let decodedId: string;
  try {
    decodedId = decodeURIComponent(rawProjectId);
  } catch {
    return null;
  }

  if (!PROJECT_ID_PATTERN.test(decodedId) || decodedId === '.' || decodedId === '..') {
    return null;
  }

  const resolvedRoot = path.resolve(projectsRoot);
  const resolvedProjectDir = path.resolve(resolvedRoot, decodedId);
  const relative = path.relative(resolvedRoot, resolvedProjectDir);

  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(path.sep)) {
    return null;
  }

  return resolvedProjectDir;
}

async function isDirectory(targetPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(targetPath);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

async function isFile(targetPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(targetPath);
    return stat.isFile();
  } catch {
    return false;
  }
}

async function readJsonFile(filePath: string): Promise<unknown | null> {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(content) as unknown;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

function emptyCollection<T>(category: CollectionCategory): CollectionRegistry<T> {
  return {
    schema_version: 1,
    category,
    records: {},
  };
}

function normalizeCollection<T>(
  raw: unknown,
  category: CollectionCategory
): CollectionRegistry<T> {
  if (!raw || typeof raw !== 'object') {
    return emptyCollection<T>(category);
  }
  const obj = raw as Partial<CollectionRegistry<T>>;
  return {
    schema_version: typeof obj.schema_version === 'number' ? obj.schema_version : 1,
    category,
    records:
      obj.records && typeof obj.records === 'object' && !Array.isArray(obj.records)
        ? obj.records
        : {},
  };
}

async function readOptionalJsonBody(
  req: IncomingMessage,
  maxBytes = MAX_BODY_BYTES
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new PiScriptError(400, `Request body exceeds ${maxBytes} bytes limit`);
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  if (!raw) {
    return {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new PiScriptError(400, 'Malformed JSON request body');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new PiScriptError(400, 'JSON object request body expected');
  }

  return parsed as Record<string, unknown>;
}

function decodeBackupIdParam(rawBackupId: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawBackupId);
  } catch {
    throw new PiScriptError(400, 'Invalid backup ID');
  }
  return validateBackupId(decoded);
}

async function loadProjectBundleFromDir(
  dirPath: string,
  fallbackId: string
): Promise<ProjectRegistryBundle | null> {
  const rawInfo = await readJsonFile(path.join(dirPath, 'project_info.json'));
  if (!rawInfo || typeof rawInfo !== 'object' || Array.isArray(rawInfo)) {
    return null;
  }

  const infoObj = rawInfo as Partial<ProjectInfo>;
  const projectInfo: ProjectInfo = {
    schema_version: typeof infoObj.schema_version === 'number' ? infoObj.schema_version : 1,
    id: typeof infoObj.id === 'string' && infoObj.id.trim() ? infoObj.id.trim() : fallbackId,
    name: typeof infoObj.name === 'string' && infoObj.name.trim() ? infoObj.name.trim() : fallbackId,
    root_path: typeof infoObj.root_path === 'string' ? infoObj.root_path : '',
    description: typeof infoObj.description === 'string' ? infoObj.description : '',
    languages: Array.isArray(infoObj.languages) ? infoObj.languages : [],
    frameworks: Array.isArray(infoObj.frameworks) ? infoObj.frameworks : [],
    entry_points: Array.isArray(infoObj.entry_points) ? infoObj.entry_points : [],
    directory_structure:
      infoObj.directory_structure && typeof infoObj.directory_structure === 'object'
        ? infoObj.directory_structure
        : {},
    coding_conventions: Array.isArray(infoObj.coding_conventions) ? infoObj.coding_conventions : [],
    architectural_decisions: Array.isArray(infoObj.architectural_decisions)
      ? infoObj.architectural_decisions
      : [],
    development_instructions:
      infoObj.development_instructions && typeof infoObj.development_instructions === 'object'
        ? infoObj.development_instructions
        : {},
    scanner_config:
      infoObj.scanner_config && typeof infoObj.scanner_config === 'object'
        ? infoObj.scanner_config
        : {},
    updated_at: typeof infoObj.updated_at === 'string' ? infoObj.updated_at : '',
  };

  const collections = await Promise.all(
    COLLECTION_CATEGORIES.map(async (category) => {
      const raw = await readJsonFile(path.join(dirPath, `${category}.json`));
      return normalizeCollection(raw, category);
    })
  );

  return {
    project_info: projectInfo,
    pages: collections[0] as ProjectRegistryBundle['pages'],
    components: collections[1] as ProjectRegistryBundle['components'],
    functionalities: collections[2] as ProjectRegistryBundle['functionalities'],
    stylesheets: collections[3] as ProjectRegistryBundle['stylesheets'],
    assets: collections[4] as ProjectRegistryBundle['assets'],
  };
}

function summarizeBundle(bundle: ProjectRegistryBundle): ProjectSummary {
  const counts: ProjectRecordCounts = {
    pages: Object.keys(bundle.pages.records).length,
    components: Object.keys(bundle.components.records).length,
    functionalities: Object.keys(bundle.functionalities.records).length,
    stylesheets: Object.keys(bundle.stylesheets.records).length,
    assets: Object.keys(bundle.assets.records).length,
  };

  return {
    id: bundle.project_info.id,
    name: bundle.project_info.name,
    description: bundle.project_info.description,
    root_path: bundle.project_info.root_path,
    updated_at: bundle.project_info.updated_at,
    counts,
  };
}

async function listProjects(projectsRoot: string): Promise<ProjectSummary[]> {
  if (!(await isDirectory(projectsRoot))) {
    return [];
  }

  const entries = await fs.readdir(projectsRoot, { withFileTypes: true });
  const summaries: ProjectSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const projectDir = resolveSafeProjectDir(projectsRoot, entry.name);
    if (!projectDir) continue;

    try {
      const bundle = await loadProjectBundleFromDir(projectDir, entry.name);
      if (bundle) {
        summaries.push(summarizeBundle(bundle));
      }
    } catch {
      // Skip unreadable/corrupt individual project folders without breaking listing
    }
  }

  summaries.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return summaries;
}

export function piBridgePlugin(options: PiBridgePluginOptions = {}): Plugin {
  let shutdownScheduled = false;

  return {
    name: 'ag-cf-pi-bridge',
    async configureServer(server: ViteDevServer) {
      const scriptConfig: PiScriptConfig = {
        pythonExecutable: options.pythonExecutable,
        scriptsDir: options.scriptsDir,
        runner: options.scriptRunner,
      };
      const activeMutations = new Set<string>();
      const watcher = setupPiWatcher(server, () => resolvePiRoot(options.piRoot), {
        watchDebounceMs: options.watchDebounceMs,
      });

      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const rawUrl = req.url ?? '/';
        const pathname = rawUrl.split('?')[0];

        if (!pathname.startsWith('/__pi/')) {
          next();
          return;
        }

        const piRoot = resolvePiRoot(options.piRoot);
        const projectsRoot = path.join(piRoot, 'Project');
        const method = (req.method ?? 'GET').toUpperCase();

        try {
          if (pathname === '/__pi/health') {
            if (method !== 'GET') {
              sendJson(res, 405, { error: 'Method Not Allowed' });
              return;
            }
            await watcher.ensureWatching();
            const hasProjectsDir = await isDirectory(projectsRoot);
            sendJson(res, 200, { ok: true, piRoot, hasProjectsDir });
            return;
          }

          if (pathname === '/__pi/projects') {
            if (method !== 'GET') {
              sendJson(res, 405, { error: 'Method Not Allowed' });
              return;
            }
            await watcher.ensureWatching();
            const projects = await listProjects(projectsRoot);
            sendJson(res, 200, { projects });
            return;
          }

          if (pathname === '/__pi/operations') {
            if (method !== 'GET') {
              sendJson(res, 405, { error: 'Method Not Allowed' });
              return;
            }
            if (!isLocalhostHost(req.headers.host)) {
              sendJson(res, 403, { error: 'Localhost request required' });
              return;
            }

            const parsedUrl = new URL(rawUrl, 'http://127.0.0.1');
            const rawProject = parsedUrl.searchParams.get('project');
            if (
              rawProject !== null &&
              rawProject !== '' &&
              (!PROJECT_ID_PATTERN.test(rawProject) || rawProject === '.' || rawProject === '..')
            ) {
              sendJson(res, 400, { error: 'Invalid project ID' });
              return;
            }

            const rawLimit = parsedUrl.searchParams.get('limit');
            const limit =
              rawLimit !== null && rawLimit.trim() !== '' ? Number(rawLimit) : undefined;
            const operations = await readOperationsLog(piRoot, {
              projectId: rawProject || undefined,
              limit,
            });
            sendJson(res, 200, { operations });
            return;
          }

          const backupSnapshotMatch = pathname.match(
            /^\/__pi\/projects\/(.*?)\/backups\/(.+)$/
          );
          if (backupSnapshotMatch) {
            const [, rawProjectId, rawBackupId] = backupSnapshotMatch;
            if (method !== 'GET') {
              sendJson(res, 405, { error: 'Method Not Allowed' });
              return;
            }
            if (!isLocalhostHost(req.headers.host)) {
              sendJson(res, 403, { error: 'Localhost request required' });
              return;
            }

            const projectDir = resolveSafeProjectDir(projectsRoot, rawProjectId);
            if (!projectDir) {
              sendJson(res, 400, { error: 'Invalid project ID' });
              return;
            }

            const projectId = decodeURIComponent(rawProjectId);
            const backupId = decodeBackupIdParam(rawBackupId);

            if (!(await isFile(path.join(projectDir, 'project_info.json')))) {
              sendJson(res, 404, { error: 'Project not found' });
              return;
            }

            const backupDir = resolveSafeBackupDir(piRoot, projectId, backupId);
            if (!(await isDirectory(backupDir))) {
              sendJson(res, 404, { error: 'Backup snapshot not found' });
              return;
            }

            const bundle = await loadProjectBundleFromDir(backupDir, projectId);
            if (!bundle) {
              sendJson(res, 404, { error: 'Backup snapshot not found' });
              return;
            }
            sendJson(res, 200, bundle);
            return;
          }

          const projectActionMatch = pathname.match(
            /^\/__pi\/projects\/(.*)\/(registries|validate|drift|scan|backups|rollback|reconcile)$/
          );
          if (projectActionMatch) {
            const [, rawProjectId, action] = projectActionMatch;
            const allowsGet =
              action === 'registries' ||
              action === 'validate' ||
              action === 'drift' ||
              action === 'backups' ||
              action === 'reconcile';
            const allowsPost =
              action === 'scan' ||
              action === 'backups' ||
              action === 'rollback' ||
              action === 'reconcile';

            if ((method === 'GET' && !allowsGet) || (method === 'POST' && !allowsPost) || (method !== 'GET' && method !== 'POST')) {
              sendJson(res, 405, { error: 'Method Not Allowed' });
              return;
            }
            if (!isLocalhostHost(req.headers.host)) {
              sendJson(res, 403, { error: 'Localhost request required' });
              return;
            }
            if (method === 'POST') {
              if (action === 'scan' && req.headers['x-ag-action'] !== 'scan') {
                sendJson(res, 403, { error: 'Confirmed X-AG-Action: scan header required' });
                return;
              }
              if (action === 'backups' && req.headers['x-ag-action'] !== 'backup') {
                sendJson(res, 403, { error: 'Confirmed X-AG-Action: backup header required' });
                return;
              }
              if (
                action === 'rollback' &&
                (req.headers['x-ag-action'] !== 'rollback' ||
                  req.headers['x-ag-confirm'] !== 'rollback')
              ) {
                sendJson(res, 403, {
                  error: 'Confirmed X-AG-Action: rollback and X-AG-Confirm: rollback headers required',
                });
                return;
              }
              if (action === 'reconcile' && req.headers['x-ag-action'] !== 'reconcile') {
                sendJson(res, 403, { error: 'Confirmed X-AG-Action: reconcile header required' });
                return;
              }
            }

            const projectDir = resolveSafeProjectDir(projectsRoot, rawProjectId);
            if (!projectDir) {
              sendJson(res, 400, { error: 'Invalid project ID' });
              return;
            }

            const projectId = decodeURIComponent(rawProjectId);
            if (action === 'registries') {
              const bundle = await loadProjectBundleFromDir(projectDir, projectId);
              if (!bundle) {
                sendJson(res, 404, { error: 'Project not found' });
                return;
              }
              sendJson(res, 200, bundle);
              return;
            }

            if (!(await isFile(path.join(projectDir, 'project_info.json')))) {
              sendJson(res, 404, { error: 'Project not found' });
              return;
            }

            if (action === 'validate') {
              const report = await runValidation(piRoot, projectId, scriptConfig);
              sendJson(res, 200, report);
              return;
            }

            if (action === 'drift') {
              const report = await runDriftScan(piRoot, projectId, scriptConfig);
              sendJson(res, 200, report);
              return;
            }

            if (action === 'scan') {
              const report = await runIncrementalScan(
                piRoot,
                projectId,
                activeMutations,
                scriptConfig
              );
              sendJson(res, 200, report);
              return;
            }

            if (action === 'backups') {
              if (method === 'GET') {
                const backups = await listProjectBackups(piRoot, projectId);
                sendJson(res, 200, { backups });
                return;
              }
              const body = await readOptionalJsonBody(req);
              if (body.label !== undefined && typeof body.label !== 'string') {
                sendJson(res, 400, { error: 'Invalid backup label' });
                return;
              }
              const result = await createProjectBackup(
                piRoot,
                projectId,
                body.label,
                activeMutations,
                scriptConfig
              );
              sendJson(res, 200, result);
              return;
            }

            if (action === 'rollback') {
              const body = await readOptionalJsonBody(req);
              if (typeof body.backupId !== 'string' || !body.backupId.trim()) {
                sendJson(res, 400, { error: 'backupId is required' });
                return;
              }
              const backupId = validateBackupId(body.backupId);
              const backupDir = resolveSafeBackupDir(piRoot, projectId, backupId);
              if (!(await isDirectory(backupDir))) {
                sendJson(res, 404, { error: 'Backup snapshot not found' });
                return;
              }
              const result = await runProjectRollback(
                piRoot,
                projectId,
                backupId,
                activeMutations,
                scriptConfig
              );
              sendJson(res, 200, result);
              return;
            }

            if (method === 'GET') {
              const report = await runReconcileDryRun(piRoot, projectId, scriptConfig);
              sendJson(res, 200, report);
              return;
            }

            const body = await readOptionalJsonBody(req);
            if (body.pruneMissing !== undefined && typeof body.pruneMissing !== 'boolean') {
              sendJson(res, 400, { error: 'Invalid pruneMissing flag' });
              return;
            }
            const report = await runReconcileApply(
              piRoot,
              projectId,
              Boolean(body.pruneMissing),
              activeMutations,
              scriptConfig
            );
            sendJson(res, 200, report);
            return;
          }

          if (pathname === '/__pi/shutdown') {
            if (method !== 'POST') {
              sendJson(res, 405, { error: 'Method Not Allowed' });
              return;
            }
            if (
              req.headers['x-ag-confirm'] !== 'shutdown' ||
              !isLocalhostHost(req.headers.host)
            ) {
              sendJson(res, 403, { error: 'Confirmed localhost shutdown header required' });
              return;
            }

            sendJson(res, 200, { ok: true, message: 'Shutting down AG-CF.Graph' });

            if (!shutdownScheduled) {
              shutdownScheduled = true;
              watcher.dispose();
              setTimeout(() => {
                if (options.onShutdown) {
                  options.onShutdown();
                  return;
                }
                const httpServer = server.httpServer as
                  | (NonNullable<ViteDevServer['httpServer']> & {
                      closeAllConnections?: () => void;
                    })
                  | null;
                httpServer?.closeAllConnections?.();
                void Promise.resolve(server.close()).finally(() => {
                  process.exit(0);
                });
                setTimeout(() => process.exit(0), 500).unref();
              }, 120);
            }
            return;
          }

          sendJson(res, 404, { error: 'Unknown bridge endpoint' });
        } catch (err) {
          if (err instanceof PiScriptError) {
            sendJson(res, err.statusCode, { error: err.message });
            return;
          }
          const message = err instanceof Error ? err.message : 'Internal bridge error';
          sendJson(res, 500, { error: message });
        }
      });

      await watcher.ensureWatching();
    },
  };
}
