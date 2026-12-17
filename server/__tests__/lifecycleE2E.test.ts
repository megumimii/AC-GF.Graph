import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectRegistryBundle } from '../../src/types/registry';
import { piBridgePlugin } from '../piBridgePlugin';

const IS_WINDOWS = process.platform === 'win32';
const activeServers: ViteDevServer[] = [];
const tempDirs: string[] = [];

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  return IS_WINDOWS ? resolved.toLowerCase() : resolved;
}

async function createTempPiRoot(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-cf-lifecycle-'));
  tempDirs.push(dir);
  return dir;
}

function buildExpectedBundle(projectId: string): ProjectRegistryBundle {
  return {
    project_info: {
      schema_version: 1,
      id: projectId,
      name: 'Lifecycle E2E App',
      root_path: `C:/repos/${projectId}`,
      description: 'Real 127.0.0.1 HTTP lifecycle verification project',
      languages: ['TypeScript'],
      frameworks: ['React'],
      entry_points: ['src/main.tsx'],
      directory_structure: {},
      coding_conventions: [],
      architectural_decisions: [],
      development_instructions: {},
      scanner_config: {},
      updated_at: '2026-12-17T00:00:00Z',
    },
    pages: {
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
    },
    components: {
      schema_version: 1,
      category: 'components',
      records: {
        Navbar: {
          id: 'Navbar',
          name: 'Navbar',
          file_location: 'src/components/Navbar.tsx',
          pages_using_it: ['HomePage'],
          functionalities_used: ['useSession'],
          file_status: 'valid',
        },
      },
    },
    functionalities: {
      schema_version: 1,
      category: 'functionalities',
      records: {
        useSession: {
          id: 'useSession',
          name: 'useSession',
          type: 'hook',
          relevant_files: ['src/hooks/useSession.ts'],
          components_using_it: ['Navbar'],
          file_status: 'valid',
        },
      },
    },
    stylesheets: {
      schema_version: 1,
      category: 'stylesheets',
      records: {
        tokens_css: {
          id: 'tokens_css',
          name: 'tokens.css',
          file_location: 'src/styles/tokens.css',
          css_variables: ['--accent-purple'],
          file_status: 'valid',
        },
      },
    },
    assets: {
      schema_version: 1,
      category: 'assets',
      records: {
        logo_svg: {
          id: 'logo_svg',
          name: 'logo.svg',
          file_location: 'src/assets/logo.svg',
          asset_type: 'svg',
          file_status: 'valid',
        },
      },
    },
  };
}

async function seedProject(piRoot: string, bundle: ProjectRegistryBundle): Promise<string> {
  const projectDir = path.join(piRoot, 'Project', bundle.project_info.id);
  await fs.mkdir(projectDir, { recursive: true });
  await fs.mkdir(path.join(piRoot, 'backups'), { recursive: true });

  await Promise.all([
    fs.writeFile(
      path.join(projectDir, 'project_info.json'),
      JSON.stringify(bundle.project_info, null, 2),
      'utf-8'
    ),
    fs.writeFile(
      path.join(projectDir, 'pages.json'),
      JSON.stringify(bundle.pages, null, 2),
      'utf-8'
    ),
    fs.writeFile(
      path.join(projectDir, 'components.json'),
      JSON.stringify(bundle.components, null, 2),
      'utf-8'
    ),
    fs.writeFile(
      path.join(projectDir, 'functionalities.json'),
      JSON.stringify(bundle.functionalities, null, 2),
      'utf-8'
    ),
    fs.writeFile(
      path.join(projectDir, 'stylesheets.json'),
      JSON.stringify(bundle.stylesheets, null, 2),
      'utf-8'
    ),
    fs.writeFile(
      path.join(projectDir, 'assets.json'),
      JSON.stringify(bundle.assets, null, 2),
      'utf-8'
    ),
  ]);

  return projectDir;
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
  await delay(40);
}

afterEach(async () => {
  vi.restoreAllMocks();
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
});

describe('127.0.0.1 HTTP lifecycle & watcher latency E2E', () => {
  it('boots under 5s, serves canonical bundles, emits registry changes under 1s, and shuts down cleanly', async () => {
    const projectId = 'e2e-demo';
    const piRoot = await createTempPiRoot();
    const expectedBundle = buildExpectedBundle(projectId);
    const projectDir = await seedProject(piRoot, expectedBundle);
    const onShutdown = vi.fn();

    // 1. Boot real HTTP-listening Vite server bound strictly to 127.0.0.1
    const bootStart = performance.now();
    const server = await createServer({
      configFile: false,
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true },
      plugins: [piBridgePlugin({ piRoot, watchDebounceMs: 40, onShutdown })],
      server: {
        host: '127.0.0.1',
        port: 0,
        strictPort: false,
      },
    });
    await server.listen();
    const startupMs = performance.now() - bootStart;
    activeServers.push(server);

    const address = server.httpServer?.address() as AddressInfo | null;
    expect(address).not.toBeNull();
    expect(address!.address).toBe('127.0.0.1');
    expect(address!.port).toBeGreaterThan(0);
    expect(startupMs).toBeLessThan(5000);

    const baseUrl = `http://127.0.0.1:${address!.port}`;

    // 2. Real fetch() checks for /__pi/health, /__pi/projects, and /__pi/projects/<id>/registries
    const healthRes = await fetch(`${baseUrl}/__pi/health`);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({
      ok: true,
      piRoot,
      hasProjectsDir: true,
    });

    const projectsRes = await fetch(`${baseUrl}/__pi/projects`);
    expect(projectsRes.status).toBe(200);
    expect(await projectsRes.json()).toEqual({
      projects: [
        {
          id: projectId,
          name: 'Lifecycle E2E App',
          description: 'Real 127.0.0.1 HTTP lifecycle verification project',
          root_path: `C:/repos/${projectId}`,
          updated_at: '2026-12-17T00:00:00Z',
          counts: {
            pages: 1,
            components: 1,
            functionalities: 1,
            stylesheets: 1,
            assets: 1,
          },
        },
      ],
    });

    const registriesRes = await fetch(`${baseUrl}/__pi/projects/${projectId}/registries`);
    expect(registriesRes.status).toBe(200);
    expect(await registriesRes.json()).toEqual(expectedBundle);

    // 3. Watcher latency (< 1000ms) on canonical pages.json write & ignore .pages.json.tmp
    await waitForWatchedDir(server, projectDir);
    const wsSendSpy = vi.spyOn(server.ws, 'send');

    await fs.writeFile(path.join(projectDir, '.pages.json.tmp'), '{"staging":true}', 'utf-8');
    await delay(140);
    expect(wsSendSpy).not.toHaveBeenCalled();

    const updatedPages = {
      schema_version: 1,
      category: 'pages',
      records: {
        ...expectedBundle.pages.records,
        SettingsPage: {
          id: 'SettingsPage',
          name: 'SettingsPage',
          file_location: 'src/pages/SettingsPage.tsx',
          components_used: ['Navbar'],
          file_status: 'valid',
        },
      },
    };

    const writeStart = performance.now();
    await fs.writeFile(
      path.join(projectDir, 'pages.json'),
      JSON.stringify(updatedPages, null, 2),
      'utf-8'
    );

    await vi.waitFor(
      () => {
        expect(wsSendSpy).toHaveBeenCalledWith('pi:registry-changed', {
          projectIds: [projectId],
          files: ['pages.json'],
          timestamp: expect.any(String),
        });
      },
      { timeout: 1000, interval: 15 }
    );
    const watcherLatencyMs = performance.now() - writeStart;
    expect(watcherLatencyMs).toBeLessThan(1000);

    // 4. Confirmed shutdown security check (403 -> 200 + onShutdown) & clean close
    const unconfirmedShutdown = await fetch(`${baseUrl}/__pi/shutdown`, {
      method: 'POST',
    });
    expect(unconfirmedShutdown.status).toBe(403);
    expect(onShutdown).not.toHaveBeenCalled();

    const confirmedShutdown = await fetch(`${baseUrl}/__pi/shutdown`, {
      method: 'POST',
      headers: { 'X-AG-Confirm': 'shutdown' },
    });
    expect(confirmedShutdown.status).toBe(200);
    expect(await confirmedShutdown.json()).toEqual({
      ok: true,
      message: 'Shutting down AG-CF.Graph',
    });

    await vi.waitFor(
      () => {
        expect(onShutdown).toHaveBeenCalledTimes(1);
      },
      { timeout: 1500, interval: 20 }
    );

    wsSendSpy.mockClear();
    await server.close();
    const serverIdx = activeServers.indexOf(server);
    if (serverIdx !== -1) {
      activeServers.splice(serverIdx, 1);
    }

    // Post-close canonical file write must emit zero events
    await fs.writeFile(
      path.join(projectDir, 'components.json'),
      JSON.stringify({ schema_version: 1, category: 'components', records: {} }),
      'utf-8'
    );
    await delay(160);
    expect(wsSendSpy).not.toHaveBeenCalled();
  }, 15_000);
});
