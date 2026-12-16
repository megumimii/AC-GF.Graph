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

export interface PiBridgePluginOptions {
  piRoot?: string;
  onShutdown?: () => void;
}

const PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

const COLLECTION_CATEGORIES: readonly CollectionCategory[] = [
  'pages',
  'components',
  'functionalities',
  'stylesheets',
  'assets',
];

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

async function loadProjectBundle(
  projectDir: string,
  fallbackId: string
): Promise<ProjectRegistryBundle | null> {
  const rawInfo = await readJsonFile(path.join(projectDir, 'project_info.json'));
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
      const raw = await readJsonFile(path.join(projectDir, `${category}.json`));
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
      const bundle = await loadProjectBundle(projectDir, entry.name);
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
    configureServer(server: ViteDevServer) {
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
            const hasProjectsDir = await isDirectory(projectsRoot);
            sendJson(res, 200, { ok: true, piRoot, hasProjectsDir });
            return;
          }

          if (pathname === '/__pi/projects') {
            if (method !== 'GET') {
              sendJson(res, 405, { error: 'Method Not Allowed' });
              return;
            }
            const projects = await listProjects(projectsRoot);
            sendJson(res, 200, { projects });
            return;
          }

          const registryMatch = pathname.match(/^\/__pi\/projects\/(.*)\/registries$/);
          if (registryMatch) {
            if (method !== 'GET') {
              sendJson(res, 405, { error: 'Method Not Allowed' });
              return;
            }
            const rawProjectId = registryMatch[1];
            const projectDir = resolveSafeProjectDir(projectsRoot, rawProjectId);
            if (!projectDir) {
              sendJson(res, 400, { error: 'Invalid project ID' });
              return;
            }
            const bundle = await loadProjectBundle(projectDir, decodeURIComponent(rawProjectId));
            if (!bundle) {
              sendJson(res, 404, { error: 'Project not found' });
              return;
            }
            sendJson(res, 200, bundle);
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
          const message = err instanceof Error ? err.message : 'Internal bridge error';
          sendJson(res, 500, { error: message });
        }
      });
    },
  };
}
