import { describe, expect, it } from 'vitest';
import { normalizeProjectRegistries } from '../normalizeGraph';
import {
  exportRegistryToMarkdown,
  exportRegistryToText,
  parseImportedRegistry,
} from '../registryPortability';
import type { ProjectRegistryBundle } from '../../types/registry';

function createPortableBundle(): ProjectRegistryBundle {
  return {
    project_info: {
      schema_version: 1,
      id: 'AG-CF.Graph',
      name: 'AG-CF.Graph Companion',
      root_path: 'C:/Users/dev/AG-CF.Graph',
      description: 'Architecture graph companion --> renders circular nodes',
      languages: ['TypeScript', 'Python'],
      frameworks: ['React', 'Vite'],
      entry_points: ['src/main.tsx'],
      directory_structure: { src: 'frontend' },
      coding_conventions: ['Use matte obsidian dark tokens'],
      architectural_decisions: ['Zero backend FastAPI'],
      development_instructions: { build: 'npm run build' },
      scanner_config: { exclude_dirs: ['node_modules'] },
      updated_at: '2026-12-17T10:00:00Z',
    },
    pages: {
      schema_version: 1,
      category: 'pages',
      records: {
        'page-workbench': {
          id: 'page-workbench',
          name: 'WorkbenchPage',
          description: 'Primary canvas shell === END AG-CF-GRAPH-BUNDLE === test',
          file_location: 'src/App.tsx',
          file_status: 'valid',
          file_hash: 'hash-app',
          components_used: ['comp-inspector'],
          functionalities_used: ['fn-client'],
          stylesheets_used: ['style-tokens'],
          assets_used: ['asset-logo'],
          external_dependencies: ['react'],
        },
      },
    },
    components: {
      schema_version: 1,
      category: 'components',
      records: {
        'comp-inspector': {
          id: 'comp-inspector',
          name: 'NodeInspector',
          description: 'Progressive L1-L4 detail drawer',
          implementation_notes: 'Keep L1 visible at top',
          file_location: 'src/components/NodeInspector.tsx',
          file_status: 'valid',
          props: {
            node: 'GraphNode | null',
            isFocusActive: 'boolean',
          },
          css_classes: ['ag-inspector', 'ag-pill'],
          css_variables: ['--bg-panel', '--accent-purple'],
          child_components: ['comp-badge'],
          functionalities_used: ['fn-client'],
          associated_stylesheets: ['style-tokens'],
          external_dependencies: ['react'],
        },
        'comp-badge': {
          id: 'comp-badge',
          name: 'StatusBadge',
          file_location: 'src/components/StatusBadge.tsx',
          file_status: 'unverified',
        },
      },
    },
    functionalities: {
      schema_version: 1,
      category: 'functionalities',
      records: {
        'fn-client': {
          id: 'fn-client',
          name: 'piClient',
          type: 'api-client',
          description: 'Local Vite bridge client',
          relevant_files: ['src/lib/piClient.ts', 'src/lib/healthOverlay.ts'],
          api_endpoints: [{ method: 'get', path: '/__pi/projects' }],
          database_entities: ['operations_log'],
          dependencies: [],
          external_dependencies: ['zod'],
          file_hashes: { 'src/lib/piClient.ts': 'hash-piclient' },
          file_status: 'valid',
        },
      },
    },
    stylesheets: {
      schema_version: 1,
      category: 'stylesheets',
      records: {
        'style-tokens': {
          id: 'style-tokens',
          name: 'tokens.css',
          file_location: 'src/styles/tokens.css',
          file_status: 'valid',
          styling_methodology: 'CSS Custom Properties',
          css_selectors: ['.ag-inspector', '.ag-pill'],
          css_variables: ['--bg-panel', '--accent-purple'],
          related_stylesheets: [],
        },
      },
    },
    assets: {
      schema_version: 1,
      category: 'assets',
      records: {
        'asset-logo': {
          id: 'asset-logo',
          name: 'logo.svg',
          file_location: 'public/logo.svg',
          asset_type: 'svg',
          file_status: 'valid',
        },
      },
    },
  };
}

describe('registryPortability exact round-trip', () => {
  it('round-trips a bundle losslessly through Markdown export and import (mode: exact)', () => {
    const original = createPortableBundle();
    const markdown = exportRegistryToMarkdown(original);

    expect(markdown).toContain('# AG-CF.Graph Companion (AG-CF.Graph)');
    expect(markdown).toContain('## Pages');
    expect(markdown).toContain('## Components');
    expect(markdown).toContain('<!-- AG-CF-GRAPH-BUNDLE:v1');

    const imported = parseImportedRegistry(markdown);
    expect(imported.mode).toBe('exact');
    expect(imported.format).toBe('md');
    expect(imported.warnings).toEqual([]);
    expect(imported.bundle).toEqual(original);
  });

  it('round-trips a bundle losslessly through plain-text export and import (mode: exact)', () => {
    const original = createPortableBundle();
    const text = exportRegistryToText(original);

    expect(text).toContain('=== PROJECT ===');
    expect(text).toContain('=== PAGES ===');
    expect(text).toContain('=== AG-CF-GRAPH-BUNDLE:v1 ===');

    const imported = parseImportedRegistry(text);
    expect(imported.mode).toBe('exact');
    expect(imported.format).toBe('txt');
    expect(imported.warnings).toEqual([]);
    expect(imported.bundle).toEqual(original);
  });

  it('normalizes missing optional collections on direct raw JSON bundle import', () => {
    const rawJson = JSON.stringify({
      project_info: {
        id: 'minimal-proj',
        name: 'Minimal Project',
      },
      components: {
        records: {
          'comp-a': {
            id: 'comp-a',
            name: 'CompA',
            file_location: 'src/CompA.tsx',
          },
        },
      },
    });

    const imported = parseImportedRegistry(rawJson);
    expect(imported.mode).toBe('exact');
    expect(imported.format).toBe('json');
    expect(imported.bundle.pages.records).toEqual({});
    expect(imported.bundle.assets.records).toEqual({});
    expect(imported.bundle.components.records['comp-a'].name).toBe('CompA');
  });
});

describe('registryPortability structured fallback parsing (mode: parsed)', () => {
  it('parses exported Markdown after stripping the embedded v1 block and feeds normalizeProjectRegistries cleanly', () => {
    const original = createPortableBundle();
    const strippedMarkdown = exportRegistryToMarkdown(original).replace(
      /\n<!-- AG-CF-GRAPH-BUNDLE:v1[\s\S]*?-->\s*$/,
      ''
    );

    const imported = parseImportedRegistry(strippedMarkdown);
    expect(imported.mode).toBe('parsed');
    expect(imported.format).toBe('md');
    expect(imported.warnings.length).toBeGreaterThan(0);

    const expectedGraph = normalizeProjectRegistries(original);
    const parsedGraph = normalizeProjectRegistries(imported.bundle);

    expect(parsedGraph.projectInfo.id).toBe('AG-CF.Graph');
    expect(parsedGraph.stats.nodeCount).toBe(expectedGraph.stats.nodeCount);
    expect(parsedGraph.stats.edgeCount).toBe(expectedGraph.stats.edgeCount);
    expect(imported.bundle.components.records['comp-inspector'].css_classes).toEqual([
      'ag-inspector',
      'ag-pill',
    ]);
    expect(imported.bundle.functionalities.records['fn-client'].relevant_files).toEqual([
      'src/lib/piClient.ts',
      'src/lib/healthOverlay.ts',
    ]);
  });

  it('parses exported plain text after stripping the embedded v1 block and feeds normalizeProjectRegistries cleanly', () => {
    const original = createPortableBundle();
    const strippedText = exportRegistryToText(original).replace(
      /\n=== AG-CF-GRAPH-BUNDLE:v1 ===[\s\S]*?=== END AG-CF-GRAPH-BUNDLE ===\s*$/,
      ''
    );

    const imported = parseImportedRegistry(strippedText);
    expect(imported.mode).toBe('parsed');
    expect(imported.format).toBe('txt');

    const expectedGraph = normalizeProjectRegistries(original);
    const parsedGraph = normalizeProjectRegistries(imported.bundle);

    expect(parsedGraph.stats.nodeCount).toBe(expectedGraph.stats.nodeCount);
    expect(parsedGraph.stats.edgeCount).toBe(expectedGraph.stats.edgeCount);
    expect(imported.bundle.stylesheets.records['style-tokens'].css_selectors).toEqual([
      '.ag-inspector',
      '.ag-pill',
    ]);
  });

  it('parses hand-authored Markdown with bold keys and derives project ID when omitted', () => {
    const handAuthoredMd = [
      '# Custom Portal',
      '- **Description:** Hand-authored architecture doc',
      '',
      '## Pages',
      '### page-home',
      '- **File:** `src/pages/Home.tsx`',
      '- **Status:** valid',
      '- **Components Used:** `comp-nav`',
      '',
      '## Components',
      '### comp-nav',
      '- **File:** `src/components/Nav.tsx`',
      '- **External:** react-router-dom',
    ].join('\n');

    const imported = parseImportedRegistry(handAuthoredMd);
    expect(imported.mode).toBe('parsed');
    expect(imported.bundle.project_info.id).toBe('custom-portal');
    expect(imported.bundle.project_info.name).toBe('Custom Portal');
    expect(imported.warnings.some((w) => w.includes('custom-portal'))).toBe(true);

    const graph = normalizeProjectRegistries(imported.bundle);
    expect(graph.stats.byCategory.pages).toBe(1);
    expect(graph.stats.byCategory.components).toBe(1);
    expect(graph.stats.byCategory.external).toBe(1);
    expect(graph.stats.issueCount).toBe(0);
  });
});

describe('registryPortability error handling', () => {
  it('throws descriptive errors for empty input, corrupted embedded JSON, invalid JSON, and gibberish', () => {
    expect(() => parseImportedRegistry('')).toThrow(/empty/i);
    expect(() => parseImportedRegistry('   \n\t  ')).toThrow(/empty/i);

    expect(() =>
      parseImportedRegistry(
        '# Broken\n<!-- AG-CF-GRAPH-BUNDLE:v1\n{not-valid-json\n-->'
      )
    ).toThrow(/corrupted embedded markdown v1 bundle json/i);

    expect(() =>
      parseImportedRegistry(
        '=== PROJECT ===\n=== AG-CF-GRAPH-BUNDLE:v1 ===\n{broken\n=== END AG-CF-GRAPH-BUNDLE ==='
      )
    ).toThrow(/corrupted embedded plain-text v1 bundle json/i);

    expect(() => parseImportedRegistry('{"foo":"bar"}')).toThrow(/project_info/i);
    expect(() => parseImportedRegistry('{"broken')).toThrow(/invalid json/i);
    expect(() =>
      parseImportedRegistry('Just some random prose without any sections or records.')
    ).toThrow(/unrecognized registry document/i);
  });
});
