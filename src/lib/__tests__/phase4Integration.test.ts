import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createServer, type ViteDevServer } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { piBridgePlugin, type PiBridgePluginOptions } from '../../../server/piBridgePlugin';
import { clearPythonCommandCache, type PiProcessRunner } from '../../../server/piScripts';
import {
  buildBatchGetCommand,
  buildCompactContextMarkdown,
  buildIdeFileUri,
} from '../agentContext';
import { normalizeProjectRegistries } from '../normalizeGraph';
import { computeRegistryDiff } from '../registryDiff';
import {
  exportRegistryToMarkdown,
  exportRegistryToText,
  parseImportedRegistry,
} from '../registryPortability';
import type { ComponentRecord, ProjectRegistryBundle } from '../../types/registry';
import type {
  BackupSnapshotSummary,
  NodeHealthSummary,
  RollbackResult,
} from '../../types/telemetry';

const activeServers: ViteDevServer[] = [];
const tempDirs: string[] = [];

async function createTempDir(prefix = 'ag-cf-p4-int-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function startBridgeServer(options: PiBridgePluginOptions = {}): Promise<{
  server: ViteDevServer;
  baseUrl: string;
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
    throw new Error('Failed to bind Vite test server');
  }
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
  };
}

function createRealisticBundle(projectId = 'AG-CF.Demo'): ProjectRegistryBundle {
  return {
    project_info: {
      schema_version: 1,
      id: projectId,
      name: 'AG-CF Demo Workbench',
      root_path: 'C:/Users/dev/AG-CF.Demo',
      description: 'Canonical Obsidian workbench test fixture',
      languages: ['TypeScript'],
      frameworks: ['React', 'Vite'],
      entry_points: ['src/App.tsx'],
      directory_structure: { src: 'frontend' },
      coding_conventions: ['Keep circular graph nodes'],
      architectural_decisions: ['Zero backend bridge'],
      development_instructions: { build: 'npm run build' },
      scanner_config: { exclude_dirs: ['node_modules'] },
      updated_at: '2026-12-17T03:00:00Z',
    },
    pages: {
      schema_version: 1,
      category: 'pages',
      records: {
        WorkbenchPage: {
          id: 'WorkbenchPage',
          name: 'WorkbenchPage',
          description: 'Main graph stage page',
          file_location: 'src/App.tsx',
          file_status: 'valid',
          components_used: ['NodeInspector'],
          functionalities_used: ['usePiLiveSync'],
          stylesheets_used: ['workbench_css'],
          assets_used: ['hero_jpg'],
          external_dependencies: ['react'],
        },
      },
    },
    components: {
      schema_version: 1,
      category: 'components',
      records: {
        NodeInspector: {
          id: 'NodeInspector',
          name: 'NodeInspector',
          description: 'Progressive Level 1-4 detail inspector with agent actions',
          implementation_notes: 'Keep Level 1 visible',
          file_location: 'src/components/NodeInspector.tsx',
          file_status: 'valid',
          props: {
            node: 'GraphNode | null',
            projectRootPath: 'string | null',
          },
          css_classes: ['ag-inspector', 'ag-inspector-actions-bar'],
          css_variables: ['--bg-panel', '--accent-purple'],
          child_components: ['StatusBadge'],
          functionalities_used: ['usePiLiveSync'],
          associated_stylesheets: ['workbench_css'],
          pages_using_it: ['WorkbenchPage'],
          external_dependencies: ['react'],
        },
        StatusBadge: {
          id: 'StatusBadge',
          name: 'StatusBadge',
          description: 'Solid status badge indicator',
          file_location: 'src/components/StatusBadge.tsx',
          file_status: 'valid',
          components_depending_on_it: ['NodeInspector'],
        },
      },
    },
    functionalities: {
      schema_version: 1,
      category: 'functionalities',
      records: {
        usePiLiveSync: {
          id: 'usePiLiveSync',
          name: 'usePiLiveSync',
          type: 'hook',
          description: 'Live Vite WebSocket registry sync',
          relevant_files: ['src/hooks/usePiLiveSync.ts'],
          api_endpoints: [{ method: 'get', path: '/__pi/projects' }],
          database_entities: ['operations_log'],
          pages_using_it: ['WorkbenchPage'],
          components_using_it: ['NodeInspector'],
          external_dependencies: ['vite'],
          file_status: 'valid',
        },
      },
    },
    stylesheets: {
      schema_version: 1,
      category: 'stylesheets',
      records: {
        workbench_css: {
          id: 'workbench_css',
          name: 'workbench.css',
          description: 'Obsidian telemetry stylesheet',
          file_location: 'src/styles/workbench.css',
          file_status: 'valid',
          styling_methodology: 'CSS Custom Properties',
          css_selectors: ['.ag-inspector', '.ag-topbar-snapshot'],
          css_variables: ['--bg-panel', '--accent-purple'],
          pages_affected: ['WorkbenchPage'],
          components_affected: ['NodeInspector'],
        },
      },
    },
    assets: {
      schema_version: 1,
      category: 'assets',
      records: {
        hero_jpg: {
          id: 'hero_jpg',
          name: 'hero.jpg',
          file_location: 'src/assets/hero.jpg',
          asset_type: 'image',
          pages_using_it: ['WorkbenchPage'],
          file_status: 'valid',
        },
      },
    },
  };
}

async function writeBundleToDir(
  dirPath: string,
  bundle: ProjectRegistryBundle
): Promise<void> {
  await fs.mkdir(dirPath, { recursive: true });
  await Promise.all([
    fs.writeFile(
      path.join(dirPath, 'project_info.json'),
      JSON.stringify(bundle.project_info, null, 2),
      'utf-8'
    ),
    fs.writeFile(
      path.join(dirPath, 'pages.json'),
      JSON.stringify(bundle.pages, null, 2),
      'utf-8'
    ),
    fs.writeFile(
      path.join(dirPath, 'components.json'),
      JSON.stringify(bundle.components, null, 2),
      'utf-8'
    ),
    fs.writeFile(
      path.join(dirPath, 'functionalities.json'),
      JSON.stringify(bundle.functionalities, null, 2),
      'utf-8'
    ),
    fs.writeFile(
      path.join(dirPath, 'stylesheets.json'),
      JSON.stringify(bundle.stylesheets, null, 2),
      'utf-8'
    ),
    fs.writeFile(
      path.join(dirPath, 'assets.json'),
      JSON.stringify(bundle.assets, null, 2),
      'utf-8'
    ),
  ]);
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
});

describe('Phase 4 end-to-end integration flows', () => {
  it('round-trips ProjectRegistryBundle through .md and .txt export/import and preserves normalized graph topology, descriptions, and CSS classes', () => {
    const sourceBundle = createRealisticBundle();
    const baselineGraph = normalizeProjectRegistries(sourceBundle);

    const mdDoc = exportRegistryToMarkdown(sourceBundle);
    const txtDoc = exportRegistryToText(sourceBundle);

    const mdImported = parseImportedRegistry(mdDoc);
    const txtImported = parseImportedRegistry(txtDoc);

    expect(mdImported.mode).toBe('exact');
    expect(mdImported.format).toBe('md');
    expect(mdImported.warnings).toEqual([]);

    expect(txtImported.mode).toBe('exact');
    expect(txtImported.format).toBe('txt');
    expect(txtImported.warnings).toEqual([]);

    const mdGraph = normalizeProjectRegistries(mdImported.bundle);
    const txtGraph = normalizeProjectRegistries(txtImported.bundle);

    expect(mdGraph.stats).toEqual(baselineGraph.stats);
    expect(txtGraph.stats).toEqual(baselineGraph.stats);
    expect(mdGraph.nodes.map((n) => n.id)).toEqual(baselineGraph.nodes.map((n) => n.id));
    expect(mdGraph.edges.map((e) => e.id)).toEqual(baselineGraph.edges.map((e) => e.id));
    expect(txtGraph.nodes.map((n) => n.id)).toEqual(baselineGraph.nodes.map((n) => n.id));
    expect(txtGraph.edges.map((e) => e.id)).toEqual(baselineGraph.edges.map((e) => e.id));

    const mdInspector = mdImported.bundle.components.records
      .NodeInspector as ComponentRecord;
    const txtInspector = txtImported.bundle.components.records
      .NodeInspector as ComponentRecord;
    expect(mdInspector.description).toBe(
      'Progressive Level 1-4 detail inspector with agent actions'
    );
    expect(mdInspector.css_classes).toEqual(['ag-inspector', 'ag-inspector-actions-bar']);
    expect(txtInspector.css_classes).toEqual(['ag-inspector', 'ag-inspector-actions-bar']);

    // Fallback human-readable section parser (without embedded v1 JSON comment)
    const strippedMd = mdDoc.replace(/<!--\s*AG-CF-GRAPH-BUNDLE:v1[\s\S]*?-->\s*/m, '');
    const parsedFallback = parseImportedRegistry(strippedMd);
    expect(parsedFallback.mode).toBe('parsed');
    const fallbackGraph = normalizeProjectRegistries(parsedFallback.bundle);
    expect(fallbackGraph.stats.nodeCount).toBe(baselineGraph.stats.nodeCount);
    const parsedInspector = parsedFallback.bundle.components.records
      .NodeInspector as ComponentRecord;
    expect(parsedInspector.description).toBe(
      'Progressive Level 1-4 detail inspector with agent actions'
    );
    expect(parsedInspector.css_classes).toEqual(['ag-inspector', 'ag-inspector-actions-bar']);
  });

  it('executes pre-rollback diff inspection and rollback restoration through piBridgePlugin', async () => {
    const piRoot = await createTempDir('ag-cf-p4-pi-');
    const scriptsDir = await createTempDir('ag-cf-p4-scripts-');
    await fs.writeFile(path.join(scriptsDir, 'transaction_manager.py'), '# stub\n', 'utf-8');
    await fs.writeFile(path.join(scriptsDir, 'project_scanner.py'), '# stub\n', 'utf-8');
    await fs.writeFile(path.join(scriptsDir, 'registry_validator.py'), '# stub\n', 'utf-8');

    const backupId = '20261217T020000Z_pre_refactor';
    const backupBundle = createRealisticBundle('demo');
    const mutatedBundle = createRealisticBundle('demo');
    mutatedBundle.project_info.description = 'Mutated description before rollback';
    mutatedBundle.components.records.TempBanner = {
      id: 'TempBanner',
      name: 'TempBanner',
      file_location: 'src/components/TempBanner.tsx',
      file_status: 'valid',
    };
    delete mutatedBundle.components.records.StatusBadge;
    (mutatedBundle.pages.records.WorkbenchPage.components_used as string[]) = [
      'NodeInspector',
      'TempBanner',
    ];

    const projectDir = path.join(piRoot, 'Project', 'demo');
    const backupDir = path.join(piRoot, 'backups', 'demo', backupId);
    await writeBundleToDir(projectDir, mutatedBundle);
    await writeBundleToDir(backupDir, backupBundle);

    const scriptRunner = vi.fn<PiProcessRunner>(async (_command, args) => {
      if (args.includes('rollback')) {
        const files = [
          'project_info.json',
          'pages.json',
          'components.json',
          'functionalities.json',
          'stylesheets.json',
          'assets.json',
        ];
        for (const filename of files) {
          await fs.copyFile(
            path.join(backupDir, filename),
            path.join(projectDir, filename)
          );
        }
        return {
          stdout: JSON.stringify({
            project: 'demo',
            backupId,
            restoredFiles: files,
            committed: true,
          }),
          stderr: '',
        };
      }
      throw new Error(`Unexpected script args: ${args.join(' ')}`);
    });

    const { baseUrl } = await startBridgeServer({
      piRoot,
      scriptsDir,
      scriptRunner,
    });

    // 1. Fetch current mutated registries and list available backups
    const currentRes = await fetch(`${baseUrl}/__pi/projects/demo/registries`);
    expect(currentRes.status).toBe(200);
    const liveMutatedBundle = (await currentRes.json()) as ProjectRegistryBundle;

    const backupsRes = await fetch(`${baseUrl}/__pi/projects/demo/backups`);
    expect(backupsRes.status).toBe(200);
    const backupsBody = (await backupsRes.json()) as {
      backups: BackupSnapshotSummary[];
    };
    expect(backupsBody.backups).toHaveLength(1);
    expect(backupsBody.backups[0]?.id).toBe(backupId);
    expect(backupsBody.backups[0]?.isComplete).toBe(true);

    // 2. Load snapshot bundle and compute pre-rollback diff
    const snapRes = await fetch(
      `${baseUrl}/__pi/projects/demo/backups/${encodeURIComponent(backupId)}`
    );
    expect(snapRes.status).toBe(200);
    const snapBundle = (await snapRes.json()) as ProjectRegistryBundle;

    const preRollbackDiff = computeRegistryDiff(liveMutatedBundle, snapBundle);
    expect(preRollbackDiff.projectInfoChangedFields).toEqual(['description']);
    expect(preRollbackDiff.totalAdded).toBe(1); // StatusBadge restored
    expect(preRollbackDiff.totalRemoved).toBe(1); // TempBanner removed
    expect(preRollbackDiff.totalModified).toBe(1); // WorkbenchPage components_used restored
    expect(preRollbackDiff.totalChanges).toBe(4);

    // 3. Execute confirmed rollback
    const rollbackRes = await fetch(`${baseUrl}/__pi/projects/demo/rollback`, {
      method: 'POST',
      headers: {
        'X-AG-Action': 'rollback',
        'X-AG-Confirm': 'rollback',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ backupId }),
    });
    expect(rollbackRes.status).toBe(200);
    const rollbackBody = (await rollbackRes.json()) as RollbackResult;
    expect(rollbackBody.committed).toBe(true);
    expect(rollbackBody.backupId).toBe(backupId);

    // 4. Reload live registries and verify zero remaining diff against backup
    const restoredRes = await fetch(`${baseUrl}/__pi/projects/demo/registries`);
    expect(restoredRes.status).toBe(200);
    const restoredBundle = (await restoredRes.json()) as ProjectRegistryBundle;
    const postRollbackDiff = computeRegistryDiff(restoredBundle, snapBundle);
    expect(postRollbackDiff.totalChanges).toBe(0);

    const restoredGraph = normalizeProjectRegistries(restoredBundle);
    const backupGraph = normalizeProjectRegistries(snapBundle);
    expect(restoredGraph.stats).toEqual(backupGraph.stats);
  });

  it('builds compact agent Markdown context, batch-get command, and safe IDE file URI for a selected graph node', () => {
    const bundle = createRealisticBundle();
    const graph = normalizeProjectRegistries(bundle);
    const inspectorNode = graph.nodes.find((n) => n.id === 'NodeInspector');
    expect(inspectorNode).toBeDefined();

    const healthSummary: NodeHealthSummary = {
      status: 'stale',
      issues: [
        {
          id: 'drift-NodeInspector',
          severity: 'warning',
          source: 'drift',
          code: 'MODIFIED_FILE',
          nodeId: 'NodeInspector',
          category: 'components',
          filePath: 'src/components/NodeInspector.tsx',
          message: 'Source file hash differs from canonical registry',
        },
      ],
    };

    const markdown = buildCompactContextMarkdown(inspectorNode!, graph, healthSummary);
    expect(markdown).toContain('# NodeInspector (components:NodeInspector)');
    expect(markdown).toContain('`src/components/NodeInspector.tsx`');
    expect(markdown).toContain('- **Status:** valid (health: stale)');
    expect(markdown).toContain('## Direct Incoming');
    expect(markdown).toContain('WorkbenchPage (`pages:WorkbenchPage`');
    expect(markdown).toContain('## Direct Outgoing');
    expect(markdown).toContain('usePiLiveSync (`functionalities:usePiLiveSync`');
    expect(markdown).toContain('## Diagnostics');
    expect(markdown).toContain('[MODIFIED_FILE]');

    const batchCmd = buildBatchGetCommand(
      inspectorNode!,
      graph,
      'C:\\Users\\dev\\.gemini\\config\\skills\\ProjectIntelligence'
    );
    expect(batchCmd).toContain('registry_manager.py');
    expect(batchCmd).toContain('batch-get AG-CF.Demo all components:NodeInspector');
    expect(batchCmd).toContain('pages:WorkbenchPage');
    expect(batchCmd).toContain('functionalities:usePiLiveSync');
    expect(batchCmd).toContain('--level 2');
    expect(batchCmd).not.toContain('ext:react');

    const ideUri = buildIdeFileUri(
      bundle.project_info.root_path,
      inspectorNode!.fileLocation
    );
    expect(ideUri).toBe(
      'vscode://file/C:/Users/dev/AG-CF.Demo/src/components/NodeInspector.tsx'
    );
    expect(buildIdeFileUri(bundle.project_info.root_path, '../secret.txt')).toBeNull();
  });
});
