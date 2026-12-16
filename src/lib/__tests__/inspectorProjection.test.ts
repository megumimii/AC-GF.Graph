import { describe, expect, it } from 'vitest';
import { projectNodeInspector } from '../inspectorProjection';
import { normalizeProjectRegistries } from '../normalizeGraph';
import type { ProjectRegistryBundle } from '../../types/registry';

function createFixtureBundle(): ProjectRegistryBundle {
  return {
    project_info: {
      schema_version: 1,
      id: 'proj-inspect',
      name: 'Inspector Demo',
      root_path: 'C:/demo',
      description: 'Test registry bundle',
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
        'page-home': {
          id: 'page-home',
          name: 'HomePage',
          file_location: 'src/pages/HomePage.tsx',
          file_status: 'valid',
          components_used: ['comp-button'],
        },
      },
    },
    components: {
      schema_version: 1,
      category: 'components',
      records: {
        'comp-button': {
          id: 'comp-button',
          name: 'PrimaryButton',
          description: 'Reusable action button',
          implementation_notes: 'Keep focus outline high-contrast',
          file_location: 'src/components/PrimaryButton.tsx',
          file_status: 'valid',
          file_hash: 'sha256-btn',
          props: {
            variant: 'primary | ghost',
            disabled: { type: 'boolean', default: false },
          },
          css_classes: ['ag-btn', 'ag-btn-primary'],
          css_variables: ['--accent-purple', '--border-subtle'],
          pages_using_it: ['page-home'],
          functionalities_used: ['fn-submit'],
          external_dependencies: ['react'],
        },
        'comp-minimal': {
          id: 'comp-minimal',
          name: 'MinimalBadge',
          file_location: 'src/components/MinimalBadge.tsx',
          auto_discovered: true,
        },
      },
    },
    functionalities: {
      schema_version: 1,
      category: 'functionalities',
      records: {
        'fn-submit': {
          id: 'fn-submit',
          name: 'SubmitHandler',
          type: 'api-client',
          description: 'Submits form payload',
          relevant_files: ['src/lib/submit.ts', 'src/lib/validate.ts'],
          api_endpoints: [
            { method: 'post', path: '/api/submit' },
            'GET /api/status',
          ],
          database_entities: ['orders', 'audit_logs'],
          file_hashes: {
            'src/lib/submit.ts': 'hash-a',
            'src/lib/validate.ts': 'hash-b',
          },
          file_status: 'valid',
        },
      },
    },
    stylesheets: {
      schema_version: 1,
      category: 'stylesheets',
      records: {
        'style-theme': {
          id: 'style-theme',
          name: 'tokens.css',
          file_location: 'src/styles/tokens.css',
          file_status: 'missing',
          styling_methodology: 'CSS Custom Properties',
          css_selectors: ['.ag-btn', ':root'],
          css_variables: ['--bg-canvas', '--accent-purple'],
          potential_overrides: ['!important on .ag-btn'],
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

describe('projectNodeInspector', () => {
  it('projects a component with props, css tokens, and incoming/outgoing edges', () => {
    const graph = normalizeProjectRegistries(createFixtureBundle());
    const buttonNode = graph.nodes.find((n) => n.id === 'comp-button')!;
    const projection = projectNodeInspector(buttonNode, graph);

    expect(projection.level1).toEqual({
      id: 'comp-button',
      label: 'PrimaryButton',
      category: 'components',
      fileLocation: 'src/components/PrimaryButton.tsx',
      relevantFiles: ['src/components/PrimaryButton.tsx'],
      description: 'Reusable action button',
      fileStatus: 'valid',
      autoDiscovered: false,
    });

    expect(projection.level2.hasAny).toBe(true);
    expect(projection.level2.props).toEqual([
      { key: 'variant', value: 'primary | ghost' },
      { key: 'disabled', value: '{"type":"boolean","default":false}' },
    ]);
    expect(projection.level2.cssClasses).toEqual(['ag-btn', 'ag-btn-primary']);
    expect(projection.level2.cssVariables).toEqual(['--accent-purple', '--border-subtle']);

    expect(projection.level3.incoming).toEqual([
      {
        nodeId: 'page-home',
        label: 'HomePage',
        category: 'pages',
        kind: 'uses_component',
      },
    ]);
    expect(projection.level3.outgoing).toEqual([
      {
        nodeId: 'ext:react',
        label: 'react',
        category: 'external',
        kind: 'external_dep',
      },
      {
        nodeId: 'fn-submit',
        label: 'SubmitHandler',
        category: 'functionalities',
        kind: 'uses_functionality',
      },
    ]);

    expect(projection.level4.implementationNotes).toBe('Keep focus outline high-contrast');
    expect(projection.level4.fileHash).toBe('sha256-btn');
    expect(JSON.parse(projection.level4.rawJson)).toMatchObject({ id: 'comp-button' });
  });

  it('projects a functionality with api endpoints, database entities, relevant files, and file hashes', () => {
    const graph = normalizeProjectRegistries(createFixtureBundle());
    const fnNode = graph.nodes.find((n) => n.id === 'fn-submit')!;
    const projection = projectNodeInspector(fnNode, graph);

    expect(projection.level1.relevantFiles).toEqual([
      'src/lib/submit.ts',
      'src/lib/validate.ts',
    ]);
    expect(projection.level2.hasAny).toBe(true);
    expect(projection.level2.functionalityType).toBe('api-client');
    expect(projection.level2.apiEndpoints).toEqual(['POST /api/submit', 'GET /api/status']);
    expect(projection.level2.databaseEntities).toEqual(['orders', 'audit_logs']);
    expect(projection.level4.fileHashes).toEqual({
      'src/lib/submit.ts': 'hash-a',
      'src/lib/validate.ts': 'hash-b',
    });
  });

  it('projects a stylesheet with selectors, variables, potential overrides, methodology, and issues', () => {
    const graph = normalizeProjectRegistries(createFixtureBundle());
    const styleNode = graph.nodes.find((n) => n.id === 'style-theme')!;
    const projection = projectNodeInspector(styleNode, graph);

    expect(projection.level2.hasAny).toBe(true);
    expect(projection.level2.stylingMethodology).toBe('CSS Custom Properties');
    expect(projection.level2.cssSelectors).toEqual(['.ag-btn', ':root']);
    expect(projection.level2.cssVariables).toEqual(['--bg-canvas', '--accent-purple']);
    expect(projection.level2.potentialOverrides).toEqual(['!important on .ag-btn']);
    expect(projection.level3.issues).toHaveLength(1);
    expect(projection.level3.issues[0].type).toBe('missing_file');
  });

  it('projects an external dependency node with packageName and incoming consumers', () => {
    const graph = normalizeProjectRegistries(createFixtureBundle());
    const extNode = graph.nodes.find((n) => n.id === 'ext:react')!;
    const projection = projectNodeInspector(extNode, graph);

    expect(projection.level1.category).toBe('external');
    expect(projection.level1.fileStatus).toBe('virtual');
    expect(projection.level2.hasAny).toBe(true);
    expect(projection.level2.packageName).toBe('react');
    expect(projection.level3.incoming).toEqual([
      {
        nodeId: 'comp-button',
        label: 'PrimaryButton',
        category: 'components',
        kind: 'external_dep',
      },
    ]);
    expect(projection.level3.outgoing).toEqual([]);
  });

  it('handles sparse auto-discovered records with undefined optional arrays safely', () => {
    const graph = normalizeProjectRegistries(createFixtureBundle());
    const minimalNode = graph.nodes.find((n) => n.id === 'comp-minimal')!;
    const projection = projectNodeInspector(minimalNode, graph);

    expect(projection.level1.autoDiscovered).toBe(true);
    expect(projection.level1.description).toBe('');
    expect(projection.level2.props).toEqual([]);
    expect(projection.level2.apiEndpoints).toEqual([]);
    expect(projection.level2.cssVariables).toEqual([]);
    expect(projection.level2.hasAny).toBe(false);
    expect(projection.level3.incoming).toEqual([]);
    expect(projection.level3.outgoing).toEqual([]);
    expect(() => JSON.parse(projection.level4.rawJson)).not.toThrow();
    expect(JSON.parse(projection.level4.rawJson)).toMatchObject({
      id: 'comp-minimal',
      auto_discovered: true,
    });
  });
});
