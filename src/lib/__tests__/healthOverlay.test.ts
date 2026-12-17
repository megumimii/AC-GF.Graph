import { describe, expect, it } from 'vitest';
import { buildHealthLensOverlay, computeHealthTelemetry } from '../healthOverlay';
import { normalizeProjectRegistries } from '../normalizeGraph';
import type { ProjectRegistryBundle } from '../../types/registry';
import type { DriftScanReport, ValidationReport } from '../../types/telemetry';

function createBundle(entryPoints: string[] = ['src/main.tsx']): ProjectRegistryBundle {
  return {
    project_info: {
      schema_version: 1,
      id: 'health-test',
      name: 'Health Test Project',
      root_path: 'C:/projects/health-test',
      description: 'Test bundle for health and drift telemetry',
      languages: ['TypeScript'],
      frameworks: ['React'],
      entry_points: entryPoints,
      directory_structure: {},
      coding_conventions: [],
      architectural_decisions: [],
      development_instructions: {},
      scanner_config: {},
      updated_at: '2026-12-17T00:00:00Z',
    },
    pages: { schema_version: 1, category: 'pages', records: {} },
    components: { schema_version: 1, category: 'components', records: {} },
    functionalities: { schema_version: 1, category: 'functionalities', records: {} },
    stylesheets: { schema_version: 1, category: 'stylesheets', records: {} },
    assets: { schema_version: 1, category: 'assets', records: {} },
  };
}

describe('healthOverlay', () => {
  it('enforces missing > stale > orphan > valid precedence across overlapping signals', () => {
    const bundle = createBundle();
    bundle.components.records.Navbar = {
      id: 'Navbar',
      name: 'Navbar',
      file_location: 'src/components/Navbar.tsx',
      functionalities_used: ['useAuth'],
      file_status: 'valid',
    };
    bundle.functionalities.records.useAuth = {
      id: 'useAuth',
      name: 'useAuth',
      relevant_files: ['src/hooks/useAuth.ts'],
      file_status: 'valid',
    };

    const graph = normalizeProjectRegistries(bundle);
    const snapshot = structuredClone(graph);

    const validation: ValidationReport = {
      project: 'health-test',
      valid: false,
      checkedAt: '2026-12-17T00:00:00Z',
      errors: [
        {
          severity: 'ERROR',
          code: 'BROKEN_RELATIONSHIP',
          category: 'components',
          record_id: 'Navbar',
          message: 'Navbar references broken relationship.',
        },
      ],
      warnings: [
        {
          severity: 'WARNING',
          code: 'OUTDATED_PATH',
          category: 'functionalities',
          record_id: 'useAuth',
          message: 'useAuth file hash drift.',
        },
      ],
    };

    const drift: DriftScanReport = {
      project: 'health-test',
      mode: 'DRY_RUN',
      new_files: [],
      // Navbar has both stale drift AND validator error -> must resolve to 'missing'
      modified_files: [['components', 'Navbar', 'src/components/Navbar.tsx']],
      stale_records: [],
      unchanged_files: 0,
      committed: false,
      checkedAt: '2026-12-17T00:00:00Z',
    };

    const result = computeHealthTelemetry(graph, validation, drift);
    expect(graph).toEqual(snapshot);
    expect(result.nodeHealth.get('Navbar')?.status).toBe('missing');
    expect(result.nodeHealth.get('useAuth')?.status).toBe('stale');
    expect(result.counts.missing).toBe(1);
    expect(result.counts.stale).toBe(1);
    expect(result.counts.valid).toBe(0);
  });

  it('deduplicates UNREGISTERED_FILE and missing-file signals across static, validator, and drift', () => {
    const bundle = createBundle();
    bundle.components.records.MissingBtn = {
      id: 'MissingBtn',
      name: 'MissingBtn',
      file_location: 'src/components/MissingBtn.tsx',
      file_status: 'missing',
    };
    bundle.components.records.Connected = {
      id: 'Connected',
      name: 'Connected',
      file_location: 'src/components/Connected.tsx',
      external_dependencies: ['react'],
      file_status: 'valid',
    };

    const graph = normalizeProjectRegistries(bundle);
    const validation: ValidationReport = {
      project: 'health-test',
      valid: true,
      checkedAt: '2026-12-17T00:00:00Z',
      errors: [],
      warnings: [
        {
          severity: 'WARNING',
          code: 'MISSING_SOURCE_FILE',
          category: 'components',
          record_id: 'MissingBtn',
          message: 'MissingBtn marked missing.',
        },
        {
          severity: 'WARNING',
          code: 'UNREGISTERED_FILE',
          category: 'filesystem',
          record_id: './vite.config.ts',
          message: 'vite.config.ts is not registered.',
        },
      ],
    };

    const drift: DriftScanReport = {
      project: 'health-test',
      mode: 'DRY_RUN',
      new_files: [['assets', 'vite_config_ts', 'vite.config.ts']],
      modified_files: [],
      stale_records: [['components', 'MissingBtn', 'src/components/MissingBtn.tsx']],
      unchanged_files: 1,
      committed: false,
      checkedAt: '2026-12-17T00:00:00Z',
    };

    const result = computeHealthTelemetry(graph, validation, drift);

    const missingBtnQueueItems = result.queue.filter((item) => item.nodeId === 'MissingBtn');
    expect(missingBtnQueueItems).toHaveLength(1);
    expect(missingBtnQueueItems[0].severity).toBe('error');

    const unregisteredItems = result.queue.filter((item) => item.code === 'UNREGISTERED_FILE');
    expect(unregisteredItems).toHaveLength(1);
    expect(unregisteredItems[0].filePath).toBe('vite.config.ts');
    expect(result.counts.unregistered).toBe(1);
    expect(result.counts.errors).toBe(1);
    expect(result.counts.warnings).toBe(1);
    expect(result.counts.totalQueue).toBe(2);
  });

  it('detects client-side orphans while exempting normalized entry_points and external nodes', () => {
    const bundle = createBundle(['./src/main.tsx']);
    bundle.pages.records.MainEntry = {
      id: 'MainEntry',
      name: 'MainEntry',
      file_location: 'src/main.tsx',
      file_status: 'valid',
    };
    bundle.components.records.LonelyWidget = {
      id: 'LonelyWidget',
      name: 'LonelyWidget',
      file_location: 'src/components/LonelyWidget.tsx',
      file_status: 'valid',
    };
    bundle.pages.records.Home = {
      id: 'Home',
      name: 'Home',
      file_location: 'src/pages/Home.tsx',
      external_dependencies: ['sigma'],
      file_status: 'valid',
    };

    const graph = normalizeProjectRegistries(bundle);
    const result = computeHealthTelemetry(graph, null, null);

    expect(result.nodeHealth.get('MainEntry')?.status).toBe('valid');
    expect(result.nodeHealth.get('LonelyWidget')?.status).toBe('orphan');
    expect(result.nodeHealth.get('Home')?.status).toBe('valid');
    expect(result.nodeHealth.get('ext:sigma')?.status).toBe('virtual');

    expect(result.counts.orphan).toBe(1);
    expect(result.counts.valid).toBe(2);
    expect(result.queue.map((i) => `${i.nodeId}:${i.code}`)).toEqual(['LonelyWidget:ORPHAN_NODE']);
  });

  it('builds semantic health overlay colors without dimming healthy nodes', () => {
    const bundle = createBundle();
    bundle.pages.records.Home = {
      id: 'Home',
      name: 'Home',
      file_location: 'src/pages/Home.tsx',
      components_used: ['BrokenCard', 'StaleCard'],
      external_dependencies: ['react'],
      file_status: 'valid',
    };
    bundle.components.records.BrokenCard = {
      id: 'BrokenCard',
      name: 'BrokenCard',
      file_location: 'src/components/BrokenCard.tsx',
      file_status: 'missing',
    };
    bundle.components.records.StaleCard = {
      id: 'StaleCard',
      name: 'StaleCard',
      file_location: 'src/components/StaleCard.tsx',
      file_status: 'valid',
    };
    bundle.assets.records.UnusedIcon = {
      id: 'UnusedIcon',
      name: 'UnusedIcon',
      file_location: 'src/assets/unused.svg',
      file_status: 'valid',
    };

    const graph = normalizeProjectRegistries(bundle);
    const drift: DriftScanReport = {
      project: 'health-test',
      mode: 'DRY_RUN',
      new_files: [],
      modified_files: [['components', 'StaleCard', 'src/components/StaleCard.tsx']],
      stale_records: [],
      unchanged_files: 1,
      committed: false,
      checkedAt: '2026-12-17T00:00:00Z',
    };

    const telemetry = computeHealthTelemetry(graph, null, drift);
    const overlay = buildHealthLensOverlay(graph.nodes, telemetry.nodeHealth, graph.edges);

    expect(overlay.dimUnmatched).toBe(false);
    expect(overlay.nodeColorOverrides?.get('BrokenCard')).toBe('#ef4444');
    expect(overlay.nodeColorOverrides?.get('StaleCard')).toBe('#f59e0b');
    expect(overlay.nodeColorOverrides?.get('UnusedIcon')).toBe('#64748b');
    expect(overlay.nodeColorOverrides?.get('Home')).toBe('#22c55e');
    expect(overlay.nodeColorOverrides?.get('ext:react')).toBe('#475569');
    expect(overlay.highlightedNodeIds).toEqual(
      new Set(['BrokenCard', 'StaleCard', 'UnusedIcon'])
    );
    expect(overlay.edgeColorOverrides?.get('Home->BrokenCard:uses_component')).toBe('#7f1d1d');
    expect(overlay.edgeColorOverrides?.get('Home->StaleCard:uses_component')).toBe('#78350f');
  });
});
