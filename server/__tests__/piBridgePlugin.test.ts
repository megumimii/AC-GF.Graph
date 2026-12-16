import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createServer, type ViteDevServer } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { piBridgePlugin, type PiBridgePluginOptions } from '../piBridgePlugin';

const activeServers: ViteDevServer[] = [];
const tempDirs: string[] = [];
const originalPiDataDir = process.env.PI_DATA_DIR;

async function createTempPiDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-cf-pi-'));
  tempDirs.push(dir);
  return dir;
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

async function writeSampleProject(
  projectsRoot: string,
  id: string,
  name: string,
  options: { omitAssetsFile?: boolean } = {}
): Promise<void> {
  const projDir = path.join(projectsRoot, id);
  await fs.mkdir(projDir, { recursive: true });

  await fs.writeFile(
    path.join(projDir, 'project_info.json'),
    JSON.stringify({
      schema_version: 1,
      id,
      name,
      root_path: `C:/repos/${id}`,
      description: `${name} canonical description`,
      languages: ['TypeScript'],
      frameworks: ['React'],
      entry_points: ['src/main.tsx'],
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
          components_used: ['Navbar'],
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
      records: {
        Navbar: {
          id: 'Navbar',
          name: 'Navbar',
          file_location: 'src/components/Navbar.tsx',
          pages_using_it: ['HomePage'],
          functionalities_used: ['useAuth'],
          file_status: 'valid',
        },
      },
    }),
    'utf-8'
  );

  await fs.writeFile(
    path.join(projDir, 'functionalities.json'),
    JSON.stringify({
      schema_version: 1,
      category: 'functionalities',
      records: {
        useAuth: {
          id: 'useAuth',
          name: 'useAuth',
          type: 'hook',
          relevant_files: ['src/hooks/useAuth.ts'],
          components_using_it: ['Navbar'],
          file_status: 'valid',
        },
      },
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

  if (!options.omitAssetsFile) {
    await fs.writeFile(
      path.join(projDir, 'assets.json'),
      JSON.stringify({
        schema_version: 1,
        category: 'assets',
        records: {
          logo_svg: {
            id: 'logo_svg',
            name: 'logo_svg',
            file_location: 'src/assets/logo.svg',
            asset_type: 'svg',
            file_status: 'valid',
          },
        },
      }),
      'utf-8'
    );
  }
}

afterEach(async () => {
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
});

describe('piBridgePlugin', () => {
  it('returns empty projects list and hasProjectsDir status when Project/ is missing or empty', async () => {
    const piRoot = await createTempPiDir();
    const { baseUrl } = await startBridgeServer({ piRoot });

    const healthMissing = await fetch(`${baseUrl}/__pi/health`);
    expect(healthMissing.status).toBe(200);
    expect(await healthMissing.json()).toEqual({
      ok: true,
      piRoot,
      hasProjectsDir: false,
    });

    const listMissing = await fetch(`${baseUrl}/__pi/projects`);
    expect(listMissing.status).toBe(200);
    expect(await listMissing.json()).toEqual({ projects: [] });

    await fs.mkdir(path.join(piRoot, 'Project'), { recursive: true });
    const healthEmpty = await fetch(`${baseUrl}/__pi/health`);
    expect(await healthEmpty.json()).toEqual({
      ok: true,
      piRoot,
      hasProjectsDir: true,
    });

    const listEmpty = await fetch(`${baseUrl}/__pi/projects`);
    expect(await listEmpty.json()).toEqual({ projects: [] });
  });

  it('lists sorted ProjectSummary records and serves all 6 canonical registries', async () => {
    const piRoot = await createTempPiDir();
    const projectsRoot = path.join(piRoot, 'Project');
    await writeSampleProject(projectsRoot, 'zeta-app', 'Zeta App');
    await writeSampleProject(projectsRoot, 'alpha-app', 'Alpha App', { omitAssetsFile: true });
    // Directory lacking project_info.json should be skipped cleanly
    await fs.mkdir(path.join(projectsRoot, 'incomplete-dir'), { recursive: true });

    const { baseUrl } = await startBridgeServer({ piRoot });

    const listRes = await fetch(`${baseUrl}/__pi/projects`);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { projects: Array<{ id: string; name: string; counts: Record<string, number> }> };

    expect(listBody.projects.map((p) => p.id)).toEqual(['alpha-app', 'zeta-app']);
    expect(listBody.projects[0].counts).toEqual({
      pages: 1,
      components: 1,
      functionalities: 1,
      stylesheets: 0,
      assets: 0,
    });
    expect(listBody.projects[1].counts).toEqual({
      pages: 1,
      components: 1,
      functionalities: 1,
      stylesheets: 0,
      assets: 1,
    });

    const regRes = await fetch(`${baseUrl}/__pi/projects/alpha-app/registries`);
    expect(regRes.status).toBe(200);
    const regBody = (await regRes.json()) as Record<string, unknown>;
    expect((regBody.project_info as { id: string }).id).toBe('alpha-app');
    expect(Object.keys((regBody.pages as { records: Record<string, unknown> }).records)).toEqual(['HomePage']);
    expect(regBody.assets).toEqual({ schema_version: 1, category: 'assets', records: {} });
  });

  it('rejects path traversal and invalid project IDs with 400 and missing projects with 404', async () => {
    const piRoot = await createTempPiDir();
    await fs.mkdir(path.join(piRoot, 'Project'), { recursive: true });
    const { baseUrl, port } = await startBridgeServer({ piRoot });

    const fetchInvalidIds = ['.secret', 'bad%2Fid', 'bad%5Cid', 'bad/nested', '..%2F..', ''];
    for (const badId of fetchInvalidIds) {
      const res = await fetch(`${baseUrl}/__pi/projects/${badId}/registries`);
      expect(res.status, `expected 400 for projectId "${badId}"`).toBe(400);
    }

    // Raw HTTP requests bypass WHATWG URL dot-segment normalization in fetch()
    for (const rawBadId of ['..', '.', '%2e%2e', '%2e']) {
      const status = await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            host: '127.0.0.1',
            port,
            path: `/__pi/projects/${rawBadId}/registries`,
            method: 'GET',
          },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          }
        );
        req.on('error', reject);
        req.end();
      });
      expect(status, `expected 400 for raw projectId "${rawBadId}"`).toBe(400);
    }

    const missingRes = await fetch(`${baseUrl}/__pi/projects/nonexistent-app/registries`);
    expect(missingRes.status).toBe(404);
  });

  it('enforces confirmed localhost POST /__pi/shutdown and invokes onShutdown callback', async () => {
    const piRoot = await createTempPiDir();
    const onShutdown = vi.fn();
    const { baseUrl, port } = await startBridgeServer({ piRoot, onShutdown });

    const getRes = await fetch(`${baseUrl}/__pi/shutdown`);
    expect(getRes.status).toBe(405);

    const unconfirmedRes = await fetch(`${baseUrl}/__pi/shutdown`, { method: 'POST' });
    expect(unconfirmedRes.status).toBe(403);
    expect(onShutdown).not.toHaveBeenCalled();

    const wrongHostStatus = await new Promise<number>((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: '/__pi/shutdown',
          method: 'POST',
          headers: {
            Host: 'evil.example.com:5173',
            'X-AG-Confirm': 'shutdown',
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        }
      );
      req.on('error', reject);
      req.end();
    });
    expect(wrongHostStatus).toBe(403);
    expect(onShutdown).not.toHaveBeenCalled();

    const validRes = await fetch(`${baseUrl}/__pi/shutdown`, {
      method: 'POST',
      headers: { 'X-AG-Confirm': 'shutdown' },
    });
    expect(validRes.status).toBe(200);
    expect(await validRes.json()).toEqual({
      ok: true,
      message: 'Shutting down AG-CF.Graph',
    });

    await new Promise((resolve) => setTimeout(resolve, 180));
    expect(onShutdown).toHaveBeenCalledTimes(1);
  });

  it('falls back to PI_DATA_DIR environment variable when explicit piRoot option is omitted', async () => {
    const piRoot = await createTempPiDir();
    await writeSampleProject(path.join(piRoot, 'Project'), 'env-proj', 'Env Project');
    process.env.PI_DATA_DIR = piRoot;

    const { baseUrl } = await startBridgeServer();
    const res = await fetch(`${baseUrl}/__pi/projects`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { projects: Array<{ id: string }> };
    expect(body.projects.map((p) => p.id)).toEqual(['env-proj']);
  });
});
