import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createServer, type ViteDevServer } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeRegistryDiff } from '../../src/lib/registryDiff';
import type { ProjectRegistryBundle } from '../../src/types/registry';
import type {
  BackupCreateResult,
  BackupSnapshotSummary,
  ReconcileReport,
  RollbackResult,
} from '../../src/types/telemetry';
import { piBridgePlugin, type PiBridgePluginOptions } from '../piBridgePlugin';
import {
  clearPythonCommandCache,
  type PiProcessRunner,
  resolvePythonCommand,
  sanitizeBackupLabel,
  validateBackupId,
} from '../piScripts';

const activeServers: ViteDevServer[] = [];
const tempDirs: string[] = [];
const originalPiDataDir = process.env.PI_DATA_DIR;
const originalPiPython = process.env.PI_PYTHON;

async function createTempDir(prefix = 'ag-cf-p4-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function createDummyScriptsDir(): Promise<string> {
  const scriptsDir = await createTempDir('ag-cf-p4-scripts-');
  await fs.writeFile(path.join(scriptsDir, 'registry_validator.py'), '# dummy\n', 'utf-8');
  await fs.writeFile(path.join(scriptsDir, 'project_scanner.py'), '# dummy\n', 'utf-8');
  await fs.writeFile(path.join(scriptsDir, 'transaction_manager.py'), '# dummy\n', 'utf-8');
  return scriptsDir;
}

async function writeBundleFiles(
  targetDir: string,
  id: string,
  options: { description?: string; includeAssets?: boolean; extraPage?: boolean } = {}
): Promise<void> {
  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(
    path.join(targetDir, 'project_info.json'),
    JSON.stringify({
      schema_version: 1,
      id,
      name: id,
      root_path: `C:/repos/${id}`,
      description: options.description ?? `${id} description`,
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

  const pageRecords: Record<string, unknown> = {
    HomePage: {
      id: 'HomePage',
      name: 'HomePage',
      file_location: 'src/pages/HomePage.tsx',
      file_status: 'valid',
    },
  };
  if (options.extraPage) {
    pageRecords.AboutPage = {
      id: 'AboutPage',
      name: 'AboutPage',
      file_location: 'src/pages/AboutPage.tsx',
      file_status: 'valid',
    };
  }

  await fs.writeFile(
    path.join(targetDir, 'pages.json'),
    JSON.stringify({ schema_version: 1, category: 'pages', records: pageRecords }),
    'utf-8'
  );
  await fs.writeFile(
    path.join(targetDir, 'components.json'),
    JSON.stringify({ schema_version: 1, category: 'components', records: {} }),
    'utf-8'
  );
  await fs.writeFile(
    path.join(targetDir, 'functionalities.json'),
    JSON.stringify({ schema_version: 1, category: 'functionalities', records: {} }),
    'utf-8'
  );
  await fs.writeFile(
    path.join(targetDir, 'stylesheets.json'),
    JSON.stringify({ schema_version: 1, category: 'stylesheets', records: {} }),
    'utf-8'
  );
  if (options.includeAssets !== false) {
    await fs.writeFile(
      path.join(targetDir, 'assets.json'),
      JSON.stringify({ schema_version: 1, category: 'assets', records: {} }),
      'utf-8'
    );
  }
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

async function rawHttpRequest(
  port: number,
  method: string,
  reqPath: string,
  headers: Record<string, string> = {},
  body?: string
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
    if (body !== undefined) {
      req.write(body);
    }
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

describe('validateBackupId and sanitizeBackupLabel', () => {
  it('rejects path traversal and malformed backup IDs while sanitizing labels safely', () => {
    expect(validateBackupId('20261217T030000Z_manual')).toBe('20261217T030000Z_manual');
    expect(() => validateBackupId('')).toThrowError(/Invalid backup ID/);
    expect(() => validateBackupId('.')).toThrowError(/Invalid backup ID/);
    expect(() => validateBackupId('..')).toThrowError(/Invalid backup ID/);
    expect(() => validateBackupId('../secret')).toThrowError(/Invalid backup ID/);
    expect(() => validateBackupId('..\\secret')).toThrowError(/Invalid backup ID/);
    expect(() => validateBackupId('a..b')).toThrowError(/Invalid backup ID/);
    expect(() => validateBackupId('snap/nested')).toThrowError(/Invalid backup ID/);

    expect(sanitizeBackupLabel('Pre Rollback!!')).toBe('Pre_Rollback');
    expect(sanitizeBackupLabel('--help')).toBe('help');
    expect(sanitizeBackupLabel('...')).toBe('manual');
    expect(sanitizeBackupLabel(undefined)).toBe('manual');
  });
});

describe('piBridgePlugin Phase 4 backup, rollback, and reconcile endpoints', () => {
  it('lists newest-first backup snapshots with completeness metadata and loads snapshots safely', async () => {
    const piRoot = await createTempDir();
    await writeBundleFiles(path.join(piRoot, 'Project', 'demo'), 'demo');

    await writeBundleFiles(
      path.join(piRoot, 'backups', 'demo', '20261217T010000Z_initial'),
      'demo',
      { description: 'Older incomplete snapshot', includeAssets: false }
    );
    await writeBundleFiles(
      path.join(piRoot, 'backups', 'demo', '20261217T033015Z_pre_scan'),
      'demo',
      { description: 'Newer complete snapshot', extraPage: true }
    );

    const { baseUrl, port } = await startBridgeServer({ piRoot });

    const listRes = await fetch(`${baseUrl}/__pi/projects/demo/backups`);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { backups: BackupSnapshotSummary[] };
    expect(listBody.backups).toHaveLength(2);
    expect(listBody.backups[0]).toMatchObject({
      id: '20261217T033015Z_pre_scan',
      createdAt: '2026-12-17T03:30:15.000Z',
      label: 'pre_scan',
      isComplete: true,
    });
    expect(listBody.backups[0]?.filesPresent).toHaveLength(6);
    expect(listBody.backups[1]).toMatchObject({
      id: '20261217T010000Z_initial',
      createdAt: '2026-12-17T01:00:00.000Z',
      label: 'initial',
      isComplete: false,
    });
    expect(listBody.backups[1]?.filesPresent).toHaveLength(5);

    // Load specific snapshot bundle
    const snapRes = await fetch(
      `${baseUrl}/__pi/projects/demo/backups/20261217T033015Z_pre_scan`
    );
    expect(snapRes.status).toBe(200);
    const snapBody = (await snapRes.json()) as ProjectRegistryBundle;
    expect(snapBody.project_info.description).toBe('Newer complete snapshot');
    expect(Object.keys(snapBody.pages.records)).toContain('AboutPage');

    // Security rejections: traversal (400), missing (404), non-localhost (403), bad method (405)
    expect((await fetch(`${baseUrl}/__pi/projects/demo/backups/..%2Fsecret`)).status).toBe(400);
    expect(
      (await rawHttpRequest(port, 'GET', '/__pi/projects/demo/backups/../secret')).status
    ).toBe(400);
    expect((await fetch(`${baseUrl}/__pi/projects/demo/backups/nonexistent_snap`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/__pi/projects/missing-proj/backups`)).status).toBe(404);
    expect(
      (
        await rawHttpRequest(port, 'GET', '/__pi/projects/demo/backups', {
          Host: 'evil.example.com:5173',
        })
      ).status
    ).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/__pi/projects/demo/backups/20261217T033015Z_pre_scan`, {
          method: 'POST',
        })
      ).status
    ).toBe(405);
  });

  it('enforces headers, 409 lock, input checks, and script args for POST /backups and POST /rollback', async () => {
    const piRoot = await createTempDir();
    const scriptsDir = await createDummyScriptsDir();
    await writeBundleFiles(path.join(piRoot, 'Project', 'demo'), 'demo');
    await writeBundleFiles(
      path.join(piRoot, 'backups', 'demo', '20261217T033015Z_pre_scan'),
      'demo'
    );

    let releaseLock: (() => void) | null = null;
    const scriptRunner = vi.fn<PiProcessRunner>(async (_command, args) => {
      if (args.includes('backup')) {
        await new Promise<void>((resolve) => {
          releaseLock = resolve;
        });
        return {
          stdout: [
            'OPERATION: BACKUP',
            'PROJECT: demo',
            'BACKUP_ID: 20261217T040000Z_Checkpoint_1',
            'STATUS: CREATED',
          ].join('\n'),
          stderr: '',
        };
      }

      if (args.includes('rollback')) {
        return {
          stdout: [
            'OPERATION: ROLLBACK',
            'PROJECT: demo',
            'BACKUP_ID: 20261217T033015Z_pre_scan',
            'RESTORED_FILES: 6',
            'TRANSACTION: COMMITTED',
          ].join('\n'),
          stderr: '',
        };
      }

      throw new Error(`Unexpected args: ${args.join(' ')}`);
    });

    const { baseUrl, port } = await startBridgeServer({
      piRoot,
      scriptsDir,
      scriptRunner,
    });

    // POST /backups security gates
    expect((await fetch(`${baseUrl}/__pi/projects/demo/backups`, { method: 'POST' })).status).toBe(
      403
    );
    expect(
      (
        await rawHttpRequest(port, 'POST', '/__pi/projects/demo/backups', {
          Host: 'evil.example.com:5173',
          'X-AG-Action': 'backup',
        })
      ).status
    ).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/__pi/projects/demo/backups`, {
          method: 'POST',
          headers: { 'X-AG-Action': 'backup', 'Content-Type': 'application/json' },
          body: '{bad json',
        })
      ).status
    ).toBe(400);

    // Concurrent lock: start POST /backups, then verify competing rollback & backup both return 409
    const backupPromise = fetch(`${baseUrl}/__pi/projects/demo/backups`, {
      method: 'POST',
      headers: { 'X-AG-Action': 'backup', 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Checkpoint 1!' }),
    });

    await vi.waitFor(() => {
      expect(releaseLock).not.toBeNull();
    });

    const concurrentBackupRes = await fetch(`${baseUrl}/__pi/projects/demo/backups`, {
      method: 'POST',
      headers: { 'X-AG-Action': 'backup' },
    });
    expect(concurrentBackupRes.status).toBe(409);

    const concurrentRollbackRes = await fetch(`${baseUrl}/__pi/projects/demo/rollback`, {
      method: 'POST',
      headers: {
        'X-AG-Action': 'rollback',
        'X-AG-Confirm': 'rollback',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ backupId: '20261217T033015Z_pre_scan' }),
    });
    expect(concurrentRollbackRes.status).toBe(409);

    releaseLock!();
    const backupRes = await backupPromise;
    expect(backupRes.status).toBe(200);
    const backupBody = (await backupRes.json()) as BackupCreateResult;
    expect(backupBody).toMatchObject({
      project: 'demo',
      backupId: '20261217T040000Z_Checkpoint_1',
      status: 'CREATED',
      createdAt: '2026-12-17T04:00:00.000Z',
    });
    expect(scriptRunner.mock.calls[0]?.[1]).toEqual([
      path.join(scriptsDir, 'transaction_manager.py'),
      '--root',
      piRoot,
      'backup',
      'demo',
      '--label',
      'Checkpoint_1',
    ]);

    // POST /rollback security gates
    expect((await fetch(`${baseUrl}/__pi/projects/demo/rollback`, { method: 'GET' })).status).toBe(
      405
    );
    expect(
      (
        await fetch(`${baseUrl}/__pi/projects/demo/rollback`, {
          method: 'POST',
          headers: { 'X-AG-Action': 'rollback', 'Content-Type': 'application/json' },
          body: JSON.stringify({ backupId: '20261217T033015Z_pre_scan' }),
        })
      ).status
    ).toBe(403);
    expect(
      (
        await rawHttpRequest(
          port,
          'POST',
          '/__pi/projects/demo/rollback',
          {
            Host: 'evil.example.com:5173',
            'X-AG-Action': 'rollback',
            'X-AG-Confirm': 'rollback',
            'Content-Type': 'application/json',
          },
          JSON.stringify({ backupId: '20261217T033015Z_pre_scan' })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await fetch(`${baseUrl}/__pi/projects/demo/rollback`, {
          method: 'POST',
          headers: {
            'X-AG-Action': 'rollback',
            'X-AG-Confirm': 'rollback',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ backupId: '../secret' }),
        })
      ).status
    ).toBe(400);

    expect(
      (
        await fetch(`${baseUrl}/__pi/projects/demo/rollback`, {
          method: 'POST',
          headers: {
            'X-AG-Action': 'rollback',
            'X-AG-Confirm': 'rollback',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ backupId: 'missing_snap' }),
        })
      ).status
    ).toBe(404);

    // Valid rollback
    const rollbackRes = await fetch(`${baseUrl}/__pi/projects/demo/rollback`, {
      method: 'POST',
      headers: {
        'X-AG-Action': 'rollback',
        'X-AG-Confirm': 'rollback',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ backupId: '20261217T033015Z_pre_scan' }),
    });
    expect(rollbackRes.status).toBe(200);
    const rollbackBody = (await rollbackRes.json()) as RollbackResult;
    expect(rollbackBody).toMatchObject({
      project: 'demo',
      backupId: '20261217T033015Z_pre_scan',
      committed: true,
    });
    expect(rollbackBody.restoredFiles).toHaveLength(6);
    expect(scriptRunner.mock.calls[1]?.[1]).toEqual([
      path.join(scriptsDir, 'transaction_manager.py'),
      '--root',
      piRoot,
      'rollback',
      'demo',
      '--backup-id',
      '20261217T033015Z_pre_scan',
    ]);
  });

  it('serves GET /reconcile and POST /reconcile with expected flags, headers, lock, and parsed report fields', async () => {
    const piRoot = await createTempDir();
    const scriptsDir = await createDummyScriptsDir();
    await writeBundleFiles(path.join(piRoot, 'Project', 'demo'), 'demo');

    let releaseReconcile: (() => void) | null = null;
    const scriptRunner = vi.fn<PiProcessRunner>(async (_command, args) => {
      if (args.includes('--dry-run')) {
        return {
          stdout: JSON.stringify({
            project: 'demo',
            mode: 'RECONCILE_DRY_RUN',
            new_files: [['components', 'Badge', 'src/components/Badge.tsx']],
            modified_files: [],
            stale_records: [['pages', 'OldPage', 'src/pages/OldPage.tsx']],
            unchanged_files: 4,
            committed: false,
            summary: { files: 5, headers: 1 },
            broken_imports: [{ file: 'src/pages/HomePage.tsx', specifier: './MissingWidget' }],
            circular_dependencies: [['CompA', 'CompB', 'CompA']],
            missing_headers: ['src/components/Badge.tsx'],
            malformed_headers: [],
            css_analysis: { missing_classes: ['ghost-btn'], potentially_unused_classes: ['old-tab'] },
          }),
          stderr: '',
        };
      }

      if (args.includes('--apply') && !args.includes('--prune-missing')) {
        await new Promise<void>((resolve) => {
          releaseReconcile = resolve;
        });
      }

      return {
        stdout: JSON.stringify({
          project: 'demo',
          mode: 'RECONCILE_APPLY',
          new_files: [],
          modified_files: [],
          stale_records: [],
          unchanged_files: 5,
          committed: true,
          committed_files: ['components.json', 'pages.json'],
          summary: { files: 5 },
        }),
        stderr: '',
      };
    });

    const { baseUrl, port } = await startBridgeServer({
      piRoot,
      scriptsDir,
      scriptRunner,
    });

    // Dry-run GET /reconcile
    const previewRes = await fetch(`${baseUrl}/__pi/projects/demo/reconcile`);
    expect(previewRes.status).toBe(200);
    const previewBody = (await previewRes.json()) as ReconcileReport;
    expect(previewBody.mode).toBe('RECONCILE_DRY_RUN');
    expect(previewBody.committed).toBe(false);
    expect(previewBody.broken_imports).toEqual([
      { file: 'src/pages/HomePage.tsx', specifier: './MissingWidget' },
    ]);
    expect(previewBody.circular_dependencies).toEqual([['CompA', 'CompB', 'CompA']]);
    expect(previewBody.css_analysis).toMatchObject({ missing_classes: ['ghost-btn'] });
    expect(scriptRunner.mock.calls[0]?.[1]).toEqual([
      path.join(scriptsDir, 'project_scanner.py'),
      'demo',
      '--root',
      piRoot,
      '--reconcile',
      '--dry-run',
      '--json',
    ]);

    // Security gates for POST /reconcile
    expect((await fetch(`${baseUrl}/__pi/projects/demo/reconcile`, { method: 'POST' })).status).toBe(
      403
    );
    expect(
      (
        await rawHttpRequest(port, 'POST', '/__pi/projects/demo/reconcile', {
          Host: 'evil.example.com:5173',
          'X-AG-Action': 'reconcile',
        })
      ).status
    ).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/__pi/projects/demo/reconcile`, {
          method: 'POST',
          headers: { 'X-AG-Action': 'reconcile', 'Content-Type': 'application/json' },
          body: JSON.stringify({ pruneMissing: 'yes' }),
        })
      ).status
    ).toBe(400);

    // Apply without --prune-missing + verify 409 lock
    const applyPromise = fetch(`${baseUrl}/__pi/projects/demo/reconcile`, {
      method: 'POST',
      headers: { 'X-AG-Action': 'reconcile', 'Content-Type': 'application/json' },
      body: JSON.stringify({ pruneMissing: false }),
    });

    await vi.waitFor(() => {
      expect(releaseReconcile).not.toBeNull();
    });

    expect(
      (
        await fetch(`${baseUrl}/__pi/projects/demo/scan`, {
          method: 'POST',
          headers: { 'X-AG-Action': 'scan' },
        })
      ).status
    ).toBe(409);

    releaseReconcile!();
    const applyRes = await applyPromise;
    expect(applyRes.status).toBe(200);
    const applyBody = (await applyRes.json()) as ReconcileReport;
    expect(applyBody.committed).toBe(true);
    expect(scriptRunner.mock.calls[1]?.[1]).toEqual([
      path.join(scriptsDir, 'project_scanner.py'),
      'demo',
      '--root',
      piRoot,
      '--reconcile',
      '--apply',
      '--json',
    ]);

    // Apply with --prune-missing
    const pruneRes = await fetch(`${baseUrl}/__pi/projects/demo/reconcile`, {
      method: 'POST',
      headers: { 'X-AG-Action': 'reconcile', 'Content-Type': 'application/json' },
      body: JSON.stringify({ pruneMissing: true }),
    });
    expect(pruneRes.status).toBe(200);
    expect(scriptRunner.mock.calls[2]?.[1]).toEqual([
      path.join(scriptsDir, 'project_scanner.py'),
      'demo',
      '--root',
      piRoot,
      '--reconcile',
      '--apply',
      '--prune-missing',
      '--json',
    ]);
  });

  it('executes real transaction_manager.py backup and rollback end-to-end when Python 3 is installed', async () => {
    const realTxPath = path.join(
      os.homedir(),
      '.gemini',
      'config',
      'skills',
      'ProjectIntelligence',
      'scripts',
      'transaction_manager.py'
    );

    let hasRealEnvironment = true;
    try {
      await fs.access(realTxPath);
      await resolvePythonCommand();
    } catch {
      hasRealEnvironment = false;
    }

    if (!hasRealEnvironment) {
      return;
    }

    const piRoot = await createTempDir('ag-cf-real-tx-');
    await writeBundleFiles(path.join(piRoot, 'Project', 'real-tx-demo'), 'real-tx-demo', {
      description: 'Original snapshot state',
    });

    const { baseUrl } = await startBridgeServer({ piRoot });

    // 1. Create named backup via bridge -> real transaction_manager.py
    const createRes = await fetch(`${baseUrl}/__pi/projects/real-tx-demo/backups`, {
      method: 'POST',
      headers: { 'X-AG-Action': 'backup', 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'before_edit' }),
    });
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as BackupCreateResult;
    expect(created.status).toBe('CREATED');
    expect(created.backupId).toContain('_before_edit');

    // 2. Mutate live project_info.json & pages.json on disk
    await writeBundleFiles(path.join(piRoot, 'Project', 'real-tx-demo'), 'real-tx-demo', {
      description: 'Corrupted agent state',
      extraPage: true,
    });

    // 3. Diff live vs snapshot before rollback
    const [liveRes, snapRes, listRes] = await Promise.all([
      fetch(`${baseUrl}/__pi/projects/real-tx-demo/registries`),
      fetch(`${baseUrl}/__pi/projects/real-tx-demo/backups/${created.backupId}`),
      fetch(`${baseUrl}/__pi/projects/real-tx-demo/backups`),
    ]);
    expect(liveRes.status).toBe(200);
    expect(snapRes.status).toBe(200);
    expect(listRes.status).toBe(200);

    const liveBundle = (await liveRes.json()) as ProjectRegistryBundle;
    const snapBundle = (await snapRes.json()) as ProjectRegistryBundle;
    const listBody = (await listRes.json()) as { backups: BackupSnapshotSummary[] };
    expect(listBody.backups.some((b) => b.id === created.backupId && b.isComplete)).toBe(true);

    const diff = computeRegistryDiff(liveBundle, snapBundle);
    expect(diff.projectInfoChangedFields).toContain('description');
    expect(diff.totalRemoved).toBe(1);

    // 4. Execute rollback and verify original description & pages restored
    const rollbackRes = await fetch(`${baseUrl}/__pi/projects/real-tx-demo/rollback`, {
      method: 'POST',
      headers: {
        'X-AG-Action': 'rollback',
        'X-AG-Confirm': 'rollback',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ backupId: created.backupId }),
    });
    expect(rollbackRes.status).toBe(200);
    const rollbackBody = (await rollbackRes.json()) as RollbackResult;
    expect(rollbackBody.committed).toBe(true);
    expect(rollbackBody.restoredFiles).toHaveLength(6);

    const restoredRes = await fetch(`${baseUrl}/__pi/projects/real-tx-demo/registries`);
    const restoredBundle = (await restoredRes.json()) as ProjectRegistryBundle;
    expect(restoredBundle.project_info.description).toBe('Original snapshot state');
    expect(Object.keys(restoredBundle.pages.records)).toEqual(['HomePage']);
  });
});
