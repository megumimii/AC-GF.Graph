import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createServer, type ViteDevServer } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { piBridgePlugin, type PiBridgePluginOptions } from '../piBridgePlugin';
import {
  clearPythonCommandCache,
  type PiProcessExecError,
  type PiProcessRunner,
  resolvePythonCommand,
} from '../piScripts';

const activeServers: ViteDevServer[] = [];
const tempDirs: string[] = [];
const originalPiDataDir = process.env.PI_DATA_DIR;
const originalPiPython = process.env.PI_PYTHON;
const IS_WINDOWS = process.platform === 'win32';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normPath(p: string): string {
  const resolved = path.resolve(p);
  return IS_WINDOWS ? resolved.toLowerCase() : resolved;
}

async function createTempDir(prefix = 'ag-cf-p3-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function createDummyScriptsDir(): Promise<string> {
  const scriptsDir = await createTempDir('ag-cf-scripts-');
  await fs.writeFile(path.join(scriptsDir, 'registry_validator.py'), '# dummy\n', 'utf-8');
  await fs.writeFile(path.join(scriptsDir, 'project_scanner.py'), '# dummy\n', 'utf-8');
  return scriptsDir;
}

async function startBridgeServer(options: PiBridgePluginOptions = {}): Promise<{
  server: ViteDevServer;
  baseUrl: string;
  port: number;
}> {
  const server = await createServer({
    configFile: false,
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true },
    plugins: [piBridgePlugin(options)],
    server: {
      host: '127.0.0.1',
      port: 0,
      ws: false,
    },
  });

  await server.listen();
  activeServers.push(server);
  const address = server.httpServer?.address() as AddressInfo | null;
  if (!address) {
    throw new Error('Failed to bind test Vite server address');
  }
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
    port: address.port,
  };
}

async function waitForWatchedDir(server: ViteDevServer, targetDir: string): Promise<void> {
  const expected = normPath(targetDir);
  await vi.waitFor(
    () => {
      const watchedKeys = Object.keys(server.watcher.getWatched()).map(normPath);
      expect(watchedKeys).toContain(expected);
    },
    { timeout: 3000, interval: 25 }
  );
  // Allow native fs.watch handle to settle after initial directory discovery
  await delay(40);
}

async function writeSampleProject(
  projectsRoot: string,
  id: string,
  options: { repoRoot?: string } = {}
): Promise<string> {
  const projDir = path.join(projectsRoot, id);
  await fs.mkdir(projDir, { recursive: true });
  const rootPath = options.repoRoot ?? `C:/repos/${id}`;

  await fs.writeFile(
    path.join(projDir, 'project_info.json'),
    JSON.stringify({
      schema_version: 1,
      id,
      name: id,
      root_path: rootPath,
      description: `${id} test project`,
      languages: ['TypeScript'],
      frameworks: ['React'],
      entry_points: ['src/pages/HomePage.tsx'],
      directory_structure: {},
      coding_conventions: [],
      architectural_decisions: [],
      development_instructions: {},
      scanner_config: {},
      updated_at: '2026-12-17T00:00:00Z',
    }),
    'utf-8'
  );

  await fs.writeFile(
    path.join(projDir, 'pages.json'),
    JSON.stringify({
      schema_version: 1,
      category: 'pages',
      records: {
        HomePage: {
          id: 'HomePage',
          name: 'HomePage',
          file_location: 'src/pages/HomePage.tsx',
          file_status: 'valid',
        },
      },
    }),
    'utf-8'
  );

  await fs.writeFile(
    path.join(projDir, 'components.json'),
    JSON.stringify({
      schema_version: 1,
      category: 'components',
      records: {},
    }),
    'utf-8'
  );

  await fs.writeFile(
    path.join(projDir, 'functionalities.json'),
    JSON.stringify({
      schema_version: 1,
      category: 'functionalities',
      records: {},
    }),
    'utf-8'
  );

  await fs.writeFile(
    path.join(projDir, 'stylesheets.json'),
    JSON.stringify({
      schema_version: 1,
      category: 'stylesheets',
      records: {},
    }),
    'utf-8'
  );

  await fs.writeFile(
    path.join(projDir, 'assets.json'),
    JSON.stringify({
      schema_version: 1,
      category: 'assets',
      records: {},
    }),
    'utf-8'
  );

  return projDir;
}

async function rawHttpRequest(
  port: number,
  method: string,
  reqPath: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf-8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

afterEach(async () => {
  vi.restoreAllMocks();
  clearPythonCommandCache();

  while (activeServers.length > 0) {
    const server = activeServers.pop();
    if (server) {
      await server.close();
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
  if (originalPiDataDir === undefined) {
    delete process.env.PI_DATA_DIR;
  } else {
    process.env.PI_DATA_DIR = originalPiDataDir;
  }
  if (originalPiPython === undefined) {
    delete process.env.PI_PYTHON;
  } else {
    process.env.PI_PYTHON = originalPiPython;
  }
});

describe('piWatcher real-time WebSocket integration', () => {
  it('emits coalesced pi:registry-changed for canonical files and ignores *.tmp and backup snapshots', async () => {
    const piRoot = await createTempDir();
    const demoDir = await writeSampleProject(path.join(piRoot, 'Project'), 'demo');
    const backupsSnapDir = path.join(piRoot, 'backups', 'demo', '2026-12-17_snap');
    await fs.mkdir(backupsSnapDir, { recursive: true });

    const { server } = await startBridgeServer({ piRoot, watchDebounceMs: 40 });
    const wsSendSpy = vi.spyOn(server.ws, 'send');
    await waitForWatchedDir(server, demoDir);
    await waitForWatchedDir(server, backupsSnapDir);

    // Ignored files: temp staging file and backup snapshot JSON
    await fs.writeFile(path.join(demoDir, '.pages.json.123.tmp'), '{"tmp":true}', 'utf-8');
    await fs.writeFile(path.join(backupsSnapDir, 'pages.json'), '{"snapshot":true}', 'utf-8');
    await delay(160);
    expect(wsSendSpy).not.toHaveBeenCalled();

    // Canonical registry edit emits coalesced event
    await fs.writeFile(
      path.join(demoDir, 'pages.json'),
      JSON.stringify({ schema_version: 1, category: 'pages', records: {} }),
      'utf-8'
    );

    await vi.waitFor(
      () => {
        expect(wsSendSpy).toHaveBeenCalledTimes(1);
      },
      { timeout: 3000, interval: 25 }
    );

    expect(wsSendSpy).toHaveBeenCalledWith('pi:registry-changed', {
      projectIds: ['demo'],
      files: ['pages.json'],
      timestamp: expect.any(String),
    });
  });

  it('emits pi:operations-updated when backups/operations.log is created or appended', async () => {
    const piRoot = await createTempDir();
    await writeSampleProject(path.join(piRoot, 'Project'), 'demo');
    const backupsDir = path.join(piRoot, 'backups');
    await fs.mkdir(backupsDir, { recursive: true });

    const { server } = await startBridgeServer({ piRoot, watchDebounceMs: 40 });
    const wsSendSpy = vi.spyOn(server.ws, 'send');
    await waitForWatchedDir(server, backupsDir);

    const logPath = path.join(backupsDir, 'operations.log');
    await fs.writeFile(
      logPath,
      JSON.stringify({
        timestamp: '2026-12-17T01:00:00Z',
        project: 'demo',
        operation: 'SCAN_INCREMENTAL',
        status: 'COMMITTED',
        modified_files: ['pages.json'],
        details: 'updated=1',
      }) + '\n',
      'utf-8'
    );

    await vi.waitFor(
      () => {
        expect(wsSendSpy).toHaveBeenCalledTimes(1);
      },
      { timeout: 3000, interval: 25 }
    );

    expect(wsSendSpy).toHaveBeenCalledWith('pi:operations-updated', {
      timestamp: expect.any(String),
    });
  });

  it('attaches watcher lazily when piRoot is created after startup and /__pi/health runs', async () => {
    const parentDir = await createTempDir();
    const delayedPiRoot = path.join(parentDir, 'delayed-pi');

    const { server, baseUrl } = await startBridgeServer({
      piRoot: delayedPiRoot,
      watchDebounceMs: 40,
    });
    const wsSendSpy = vi.spyOn(server.ws, 'send');

    const initialHealth = await fetch(`${baseUrl}/__pi/health`);
    expect(await initialHealth.json()).toEqual({
      ok: true,
      piRoot: delayedPiRoot,
      hasProjectsDir: false,
    });

    const demoDir = await writeSampleProject(path.join(delayedPiRoot, 'Project'), 'demo');
    const afterHealth = await fetch(`${baseUrl}/__pi/health`);
    expect(await afterHealth.json()).toEqual({
      ok: true,
      piRoot: delayedPiRoot,
      hasProjectsDir: true,
    });

    await waitForWatchedDir(server, demoDir);

    await fs.writeFile(
      path.join(demoDir, 'components.json'),
      JSON.stringify({
        schema_version: 1,
        category: 'components',
        records: {
          Nav: { id: 'Nav', name: 'Nav', file_location: 'src/Nav.tsx', file_status: 'valid' },
        },
      }),
      'utf-8'
    );

    await vi.waitFor(
      () => {
        expect(wsSendSpy).toHaveBeenCalledTimes(1);
      },
      { timeout: 3000, interval: 25 }
    );

    expect(wsSendSpy).toHaveBeenCalledWith('pi:registry-changed', {
      projectIds: ['demo'],
      files: ['components.json'],
      timestamp: expect.any(String),
    });
  });

  it('cancels pending timers and emits zero events after server.close()', async () => {
    const piRoot = await createTempDir();
    const demoDir = await writeSampleProject(path.join(piRoot, 'Project'), 'demo');

    const { server } = await startBridgeServer({ piRoot, watchDebounceMs: 60 });
    const wsSendSpy = vi.spyOn(server.ws, 'send');
    await waitForWatchedDir(server, demoDir);

    // Close immediately while any change would still be pending or before further writes
    await fs.writeFile(
      path.join(demoDir, 'pages.json'),
      JSON.stringify({ schema_version: 1, category: 'pages', records: {} }),
      'utf-8'
    );
    await server.close();

    await fs.writeFile(
      path.join(demoDir, 'assets.json'),
      JSON.stringify({ schema_version: 1, category: 'assets', records: {} }),
      'utf-8'
    );
    await delay(140);

    expect(wsSendSpy).not.toHaveBeenCalled();
  });
});

describe('operations log & Python CLI bridge endpoints', () => {
  it('reads backups/operations.log newest-first, ignores corrupt lines, filters project/limit, and validates query params', async () => {
    const piRoot = await createTempDir();
    const { baseUrl, port } = await startBridgeServer({ piRoot });

    // Missing operations.log returns empty array
    const emptyRes = await fetch(`${baseUrl}/__pi/operations`);
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toEqual({ operations: [] });

    const backupsDir = path.join(piRoot, 'backups');
    await fs.mkdir(backupsDir, { recursive: true });
    const lines = [
      '',
      '{not-valid-json',
      JSON.stringify({
        timestamp: '2026-12-17T01:00:00Z',
        project: 'demo',
        operation: 'CREATE_PROJECT',
        status: 'COMMITTED',
        modified_files: ['project_info.json'],
        details: 'created',
      }),
      JSON.stringify({
        timestamp: '2026-12-17T01:05:00Z',
        project: 'other-proj',
        operation: 'SCAN_FULL',
        status: 'COMMITTED',
        modified_files: ['pages.json'],
        details: 'other',
      }),
      JSON.stringify({
        timestamp: '2026-12-17T01:10:00Z',
        project: 'demo',
        operation: 'SCAN_INCREMENTAL',
        status: 'COMMITTED',
        modified_files: ['components.json'],
        details: 'second',
      }),
      JSON.stringify({
        timestamp: '2026-12-17T01:15:00Z',
        project: 'demo',
        operation: 'ROLLBACK',
        status: 'ROLLED_BACK',
        modified_files: ['components.json'],
        details: 'third',
      }),
    ];
    await fs.writeFile(path.join(backupsDir, 'operations.log'), lines.join('\n'), 'utf-8');

    const filteredRes = await fetch(`${baseUrl}/__pi/operations?project=demo&limit=2`);
    expect(filteredRes.status).toBe(200);
    const filteredBody = (await filteredRes.json()) as {
      operations: Array<{ timestamp: string; project: string; operation: string }>;
    };
    expect(filteredBody.operations.map((entry) => entry.operation)).toEqual([
      'ROLLBACK',
      'SCAN_INCREMENTAL',
    ]);
    expect(filteredBody.operations.every((entry) => entry.project === 'demo')).toBe(true);

    const badProjectRes = await fetch(`${baseUrl}/__pi/operations?project=.hidden`);
    expect(badProjectRes.status).toBe(400);

    const wrongMethodRes = await fetch(`${baseUrl}/__pi/operations`, { method: 'POST' });
    expect(wrongMethodRes.status).toBe(405);

    const badHost = await rawHttpRequest(port, 'GET', '/__pi/operations', {
      Host: 'evil.example.com:5173',
    });
    expect(badHost.status).toBe(403);
  });

  it('handles /validate exit code 0 and exit code 2 as HTTP 200 and enforces security checks', async () => {
    const piRoot = await createTempDir();
    const scriptsDir = await createDummyScriptsDir();
    await writeSampleProject(path.join(piRoot, 'Project'), 'demo');

    let nextMode: 'valid' | 'invalid-exit-2' = 'valid';
    const scriptRunner = vi.fn<PiProcessRunner>(async () => {
      if (nextMode === 'valid') {
        return {
          stdout: JSON.stringify({
            project: 'demo',
            valid: true,
            errors: [],
            warnings: [
              {
                severity: 'WARNING',
                code: 'UNREGISTERED_FILE',
                category: 'filesystem',
                record_id: 'src/extra.ts',
                message: 'Unregistered file',
              },
            ],
          }),
          stderr: '',
        };
      }

      const err = new Error('Validation failed with exit code 2') as PiProcessExecError;
      err.code = 2;
      err.stdout = JSON.stringify({
        project: 'demo',
        valid: false,
        errors: [
          {
            severity: 'ERROR',
            code: 'MISSING_SOURCE_FILE',
            category: 'pages',
            record_id: 'HomePage',
            message: 'Missing file src/pages/HomePage.tsx',
          },
        ],
        warnings: [],
      });
      err.stderr = '';
      throw err;
    });

    const { baseUrl, port } = await startBridgeServer({
      piRoot,
      scriptsDir,
      scriptRunner,
    });

    const validRes = await fetch(`${baseUrl}/__pi/projects/demo/validate`);
    expect(validRes.status).toBe(200);
    const validBody = (await validRes.json()) as {
      valid: boolean;
      warnings: unknown[];
      checkedAt: string;
    };
    expect(validBody.valid).toBe(true);
    expect(validBody.warnings).toHaveLength(1);
    expect(typeof validBody.checkedAt).toBe('string');
    expect(scriptRunner).toHaveBeenCalledWith(
      'python',
      [path.join(scriptsDir, 'registry_validator.py'), 'demo', '--root', piRoot, '--json'],
      expect.objectContaining({ timeoutMs: 15_000 })
    );

    nextMode = 'invalid-exit-2';
    const invalidRes = await fetch(`${baseUrl}/__pi/projects/demo/validate`);
    expect(invalidRes.status).toBe(200);
    const invalidBody = (await invalidRes.json()) as {
      valid: boolean;
      errors: Array<{ code: string; record_id: string }>;
    };
    expect(invalidBody.valid).toBe(false);
    expect(invalidBody.errors[0]).toMatchObject({
      code: 'MISSING_SOURCE_FILE',
      record_id: 'HomePage',
    });

    expect((await fetch(`${baseUrl}/__pi/projects/..%2F../validate`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/__pi/projects/missing-proj/validate`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/__pi/projects/demo/validate`, { method: 'POST' })).status).toBe(
      405
    );
    expect(
      (
        await rawHttpRequest(port, 'GET', '/__pi/projects/demo/validate', {
          Host: 'evil.example.com:5173',
        })
      ).status
    ).toBe(403);
  });

  it('runs /drift with --incremental --dry-run --json (never --discover) and enforces /scan lock and CSRF header', async () => {
    const piRoot = await createTempDir();
    const scriptsDir = await createDummyScriptsDir();
    await writeSampleProject(path.join(piRoot, 'Project'), 'demo');

    let releaseScan: (() => void) | null = null;
    const scriptRunner = vi.fn<PiProcessRunner>(async (_command, args) => {
      if (args.includes('--dry-run')) {
        return {
          stdout: JSON.stringify({
            project: 'demo',
            mode: 'DRY_RUN',
            new_files: [['components', 'NewComp', 'src/components/NewComp.tsx']],
            modified_files: [],
            stale_records: [],
            unchanged_files: 1,
            committed: false,
          }),
          stderr: '',
        };
      }

      await new Promise<void>((resolve) => {
        releaseScan = resolve;
      });
      return {
        stdout: JSON.stringify({
          project: 'demo',
          mode: 'INCREMENTAL',
          new_files: [],
          modified_files: [],
          stale_records: [],
          unchanged_files: 2,
          committed: true,
          updated_registries: { components: 1 },
          committed_files: ['components.json'],
        }),
        stderr: '',
      };
    });

    const { baseUrl, port } = await startBridgeServer({
      piRoot,
      scriptsDir,
      scriptRunner,
    });

    // Read-only drift check
    const driftRes = await fetch(`${baseUrl}/__pi/projects/demo/drift`);
    expect(driftRes.status).toBe(200);
    const driftBody = (await driftRes.json()) as {
      mode: string;
      committed: boolean;
      new_files: unknown[];
    };
    expect(driftBody.mode).toBe('DRY_RUN');
    expect(driftBody.committed).toBe(false);
    expect(driftBody.new_files).toHaveLength(1);

    const driftArgs = scriptRunner.mock.calls[0]?.[1] ?? [];
    expect(driftArgs).toEqual([
      path.join(scriptsDir, 'project_scanner.py'),
      'demo',
      '--root',
      piRoot,
      '--incremental',
      '--dry-run',
      '--json',
    ]);
    expect(driftArgs).not.toContain('--discover');

    // /scan security & method gates
    expect((await fetch(`${baseUrl}/__pi/projects/demo/scan`, { method: 'GET' })).status).toBe(405);
    expect((await fetch(`${baseUrl}/__pi/projects/demo/scan`, { method: 'POST' })).status).toBe(
      403
    );
    expect(
      (
        await rawHttpRequest(port, 'POST', '/__pi/projects/demo/scan', {
          Host: 'evil.example.com:5173',
          'X-AG-Action': 'scan',
        })
      ).status
    ).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/__pi/projects/missing-proj/scan`, {
          method: 'POST',
          headers: { 'X-AG-Action': 'scan' },
        })
      ).status
    ).toBe(404);

    // Concurrent 409 lock
    const firstScanPromise = fetch(`${baseUrl}/__pi/projects/demo/scan`, {
      method: 'POST',
      headers: { 'X-AG-Action': 'scan' },
    });

    await vi.waitFor(() => {
      expect(releaseScan).not.toBeNull();
    });

    const conflictRes = await fetch(`${baseUrl}/__pi/projects/demo/scan`, {
      method: 'POST',
      headers: { 'X-AG-Action': 'scan' },
    });
    expect(conflictRes.status).toBe(409);

    releaseScan!();
    const firstScanRes = await firstScanPromise;
    expect(firstScanRes.status).toBe(200);
    const firstScanBody = (await firstScanRes.json()) as { mode: string; committed: boolean };
    expect(firstScanBody.mode).toBe('INCREMENTAL');
    expect(firstScanBody.committed).toBe(true);

    const scanArgs = scriptRunner.mock.calls[1]?.[1] ?? [];
    expect(scanArgs).toEqual([
      path.join(scriptsDir, 'project_scanner.py'),
      'demo',
      '--root',
      piRoot,
      '--incremental',
      '--json',
    ]);

    // Lock released after completion
    releaseScan = null;
    const secondScanPromise = fetch(`${baseUrl}/__pi/projects/demo/scan`, {
      method: 'POST',
      headers: { 'X-AG-Action': 'scan' },
    });
    await vi.waitFor(() => {
      expect(releaseScan).not.toBeNull();
    });
    releaseScan!();
    expect((await secondScanPromise).status).toBe(200);
  });

  it('rejects Windows Store stubs and falls back to working Python 3 runtime in resolvePythonCommand', async () => {
    const probeRunner = vi.fn<PiProcessRunner>(async (executable) => {
      if (executable === 'python' || executable === 'python3') {
        return { stdout: '', stderr: '' };
      }
      return { stdout: 'Python 3.13.5\n', stderr: '' };
    });

    const resolved = await resolvePythonCommand(undefined, probeRunner);
    if (IS_WINDOWS) {
      expect(resolved).toEqual({ executable: 'py', prefixArgs: ['-3'] });
    } else {
      expect(resolved).toEqual({ executable: 'python', prefixArgs: [] });
    }
  });

  it('executes real registry_validator.py via execFile against an isolated temp piRoot when Python 3 is installed', async () => {
    const realValidatorPath = path.join(
      os.homedir(),
      '.gemini',
      'config',
      'skills',
      'ProjectIntelligence',
      'scripts',
      'registry_validator.py'
    );

    let hasRealEnvironment = true;
    try {
      await fs.access(realValidatorPath);
      await resolvePythonCommand();
    } catch {
      hasRealEnvironment = false;
    }

    if (!hasRealEnvironment) {
      return;
    }

    const piRoot = await createTempDir('ag-cf-real-pi-');
    const repoRoot = await createTempDir('ag-cf-real-repo-');
    await writeSampleProject(path.join(piRoot, 'Project'), 'real-demo', { repoRoot });

    // Omit HomePage.tsx on disk first so real registry_validator.py exits with code 2
    const { baseUrl } = await startBridgeServer({ piRoot });
    const invalidRes = await fetch(`${baseUrl}/__pi/projects/real-demo/validate`);
    expect(invalidRes.status).toBe(200);
    const invalidBody = (await invalidRes.json()) as {
      project: string;
      valid: boolean;
      errors: Array<{ code: string }>;
    };
    expect(invalidBody.project).toBe('real-demo');
    expect(invalidBody.valid).toBe(false);
    expect(invalidBody.errors.some((issue) => issue.code === 'MISSING_SOURCE_FILE')).toBe(true);

    // Create the expected source file on disk so real registry_validator.py exits 0
    await fs.mkdir(path.join(repoRoot, 'src', 'pages'), { recursive: true });
    await fs.writeFile(
      path.join(repoRoot, 'src', 'pages', 'HomePage.tsx'),
      'export function HomePage() { return null; }\n',
      'utf-8'
    );

    const validRes = await fetch(`${baseUrl}/__pi/projects/real-demo/validate`);
    expect(validRes.status).toBe(200);
    const validBody = (await validRes.json()) as {
      project: string;
      valid: boolean;
      errors: unknown[];
    };
    expect(validBody.project).toBe('real-demo');
    expect(validBody.valid).toBe(true);
    expect(validBody.errors).toEqual([]);
  });
});
