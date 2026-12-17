import { describe, expect, it } from 'vitest';
import {
  buildBatchGetCommand,
  buildCompactContextMarkdown,
  buildIdeFileUri,
} from '../agentContext';
import { normalizeProjectRegistries } from '../normalizeGraph';
import type { ProjectRegistryBundle } from '../../types/registry';
import type { NodeHealthSummary } from '../../types/telemetry';

function createContextBundle(options: { includeMoreNeighbors?: number } = {}): ProjectRegistryBundle {
  const extraComponents: ProjectRegistryBundle['components']['records'] = {};
  const pageComponentsUsed = ['comp-button'];

  for (let i = 1; i <= (options.includeMoreNeighbors ?? 0); i++) {
    const compId = `comp-extra-${i}`;
    pageComponentsUsed.push(compId);
    extraComponents[compId] = {
      id: compId,
      name: `ExtraComp${i}`,
      file_location: `src/components/ExtraComp${i}.tsx`,
      file_status: 'valid',
    };
  }

  return {
    project_info: {
      schema_version: 1,
      id: 'AG-CF.Graph',
      name: 'AG-CF.Graph',
      root_path: 'C:\\Users\\dev\\AG-CF.Graph',
      description: 'Companion architecture graph',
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
          description: 'Main workspace entry page',
          file_location: 'src/pages/HomePage.tsx',
          file_status: 'valid',
          components_used: pageComponentsUsed,
          stylesheets_used: ['style-tokens'],
          external_dependencies: ['react'],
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
          description: 'Accessible trigger button',
          file_location: 'src/components/PrimaryButton.tsx',
          file_status: 'valid',
          props: {
            variant: 'primary | ghost',
            disabled: 'boolean',
          },
          css_classes: ['ag-btn', 'ag-btn-primary'],
          css_variables: ['--accent-purple'],
          functionalities_used: ['fn-save'],
          associated_stylesheets: ['style-tokens'],
          external_dependencies: ['react'],
        },
        ...extraComponents,
      },
    },
    functionalities: {
      schema_version: 1,
      category: 'functionalities',
      records: {
        'fn-save': {
          id: 'fn-save',
          name: 'SaveWorkspace',
          type: 'api-client',
          description: 'Persists workspace state',
          relevant_files: ['src/lib/save.ts'],
          api_endpoints: [{ method: 'post', path: '/api/save' }],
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
          file_status: 'missing',
          css_selectors: ['.ag-btn', ':root'],
          css_variables: ['--accent-purple'],
        },
      },
    },
    assets: {
      schema_version: 1,
      category: 'assets',
      records: {},
    },
  };
}

describe('buildBatchGetCommand', () => {
  it('builds a valid batch-get command for an internal component with 1-hop internal neighbors and excludes external nodes', () => {
    const graph = normalizeProjectRegistries(createContextBundle());
    const button = graph.nodes.find((n) => n.id === 'comp-button')!;

    const cmd = buildBatchGetCommand(button, graph, 'C:\\Users\\dev\\.gemini\\config\\skills\\ProjectIntelligence\\');

    expect(cmd).toBe(
      'python "C:/Users/dev/.gemini/config/skills/ProjectIntelligence/scripts/registry_manager.py" ' +
        'batch-get AG-CF.Graph all components:comp-button pages:page-home functionalities:fn-save stylesheets:style-tokens --level 2'
    );
    expect(cmd).not.toContain('external:');
    expect(cmd).not.toContain('ext:react');
  });

  it('caps direct 1-hop internal neighbor tokens at 12 and uses default PI path when piRoot is omitted', () => {
    const graph = normalizeProjectRegistries(createContextBundle({ includeMoreNeighbors: 16 }));
    const home = graph.nodes.find((n) => n.id === 'page-home')!;

    const cmd = buildBatchGetCommand(home, graph);
    const tokenSection = cmd.split(' all ')[1].replace(' --level 2', '').split(' ');

    expect(cmd).toContain(
      'python "~/.gemini/config/skills/ProjectIntelligence/scripts/registry_manager.py" batch-get AG-CF.Graph all'
    );
    // 1 selected node + 12 capped direct 1-hop neighbors
    expect(tokenSection).toHaveLength(13);
    expect(tokenSection[0]).toBe('pages:page-home');
    expect(cmd).not.toContain('external:');
  });

  it('never passes external: to registry_manager.py when an external node is selected', () => {
    const graph = normalizeProjectRegistries(createContextBundle());
    const extNode = graph.nodes.find((n) => n.id === 'ext:react')!;

    const cmdWithCallers = buildBatchGetCommand(extNode, graph);
    expect(cmdWithCallers).toContain('batch-get AG-CF.Graph all');
    expect(cmdWithCallers).toContain('components:comp-button');
    expect(cmdWithCallers).toContain('pages:page-home');
    expect(cmdWithCallers).not.toContain('external:');
    expect(cmdWithCallers).not.toContain('ext:react');

    // Isolated external node fallback to --level 1 search hint
    const isolatedGraph = normalizeProjectRegistries(createContextBundle());
    isolatedGraph.edges = isolatedGraph.edges.filter((edge) => edge.target !== 'ext:react');
    const cmdIsolated = buildBatchGetCommand(extNode, isolatedGraph);
    expect(cmdIsolated).toBe(
      'python "~/.gemini/config/skills/ProjectIntelligence/scripts/registry_manager.py" search AG-CF.Graph all react --level 1'
    );
    expect(cmdIsolated).not.toContain('external:');
  });
});

describe('buildCompactContextMarkdown', () => {
  it('includes description, props, incoming/outgoing links, and diagnostics concisely', () => {
    const graph = normalizeProjectRegistries(createContextBundle());
    const button = graph.nodes.find((n) => n.id === 'comp-button')!;
    const health: NodeHealthSummary = {
      status: 'stale',
      issues: [
        {
          id: 'drift-1',
          severity: 'warning',
          source: 'drift',
          code: 'MODIFIED_FILE',
          nodeId: 'comp-button',
          category: 'components',
          filePath: 'src/components/PrimaryButton.tsx',
          message: 'Source file modified since last registry hash',
        },
      ],
    };

    const md = buildCompactContextMarkdown(button, graph, health);

    expect(md).toContain('# PrimaryButton (components:comp-button)');
    expect(md).toContain('- **Files:** `src/components/PrimaryButton.tsx`');
    expect(md).toContain('- **Status:** valid (health: stale)');
    expect(md).toContain('- **Description:** Accessible trigger button');
    expect(md).toContain('- **Props:** variant: primary | ghost, disabled: boolean');
    expect(md).toContain('- **CSS Classes:** ag-btn, ag-btn-primary');
    expect(md).toContain('## Direct Incoming');
    expect(md).toContain('HomePage (`pages:page-home`, uses_component)');
    expect(md).toContain('## Direct Outgoing');
    expect(md).toContain('SaveWorkspace (`functionalities:fn-save`, uses_functionality)');
    expect(md).toContain('tokens.css (`stylesheets:style-tokens`, uses_stylesheet)');
    expect(md).toContain('## Diagnostics');
    expect(md).toContain('[MODIFIED_FILE] Source file modified since last registry hash');
  });

  it('omits Diagnostics section when no static or live issues exist', () => {
    const graph = normalizeProjectRegistries(createContextBundle());
    const fnNode = graph.nodes.find((n) => n.id === 'fn-save')!;

    const md = buildCompactContextMarkdown(fnNode, graph);

    expect(md).toContain('# SaveWorkspace (functionalities:fn-save)');
    expect(md).toContain('- **API Endpoints:** POST /api/save');
    expect(md).not.toContain('## Diagnostics');
  });
});

describe('buildIdeFileUri', () => {
  it('normalizes Windows and POSIX root + relative paths cleanly', () => {
    expect(buildIdeFileUri('C:\\Users\\dev\\app', 'src\\App.tsx')).toBe(
      'vscode://file/C:/Users/dev/app/src/App.tsx'
    );
    expect(buildIdeFileUri('C:\\Users\\dev\\app\\', './src/components/Button.tsx')).toBe(
      'vscode://file/C:/Users/dev/app/src/components/Button.tsx'
    );
    expect(buildIdeFileUri('/Users/dev/app', 'src/App.tsx')).toBe(
      'vscode://file/Users/dev/app/src/App.tsx'
    );
    expect(buildIdeFileUri('/Users/dev/app/', '/src/App.tsx', 'cursor')).toBe(
      'cursor://file/Users/dev/app/src/App.tsx'
    );
  });

  it('rejects missing inputs, traversal segments, drive escapes, UNC paths, and URL protocols', () => {
    expect(buildIdeFileUri('', 'src/App.tsx')).toBeNull();
    expect(buildIdeFileUri(null, 'src/App.tsx')).toBeNull();
    expect(buildIdeFileUri('C:\\Users\\dev\\app', '')).toBeNull();
    expect(buildIdeFileUri('C:\\Users\\dev\\app', '../secret')).toBeNull();
    expect(buildIdeFileUri('C:\\Users\\dev\\app', 'src/../../secret.env')).toBeNull();
    expect(buildIdeFileUri('C:\\Users\\dev\\app', 'C:/escape')).toBeNull();
    expect(buildIdeFileUri('C:\\Users\\dev\\app', 'D:\\escape\\file.ts')).toBeNull();
    expect(buildIdeFileUri('C:\\Users\\dev\\app', 'https://evil.example/payload')).toBeNull();
    expect(buildIdeFileUri('C:\\Users\\dev\\app', 'file:///etc/passwd')).toBeNull();
    expect(buildIdeFileUri('C:\\Users\\dev\\app', '//evil/share/file.ts')).toBeNull();
    expect(buildIdeFileUri('vscode://file/evil', 'src/App.tsx')).toBeNull();
    expect(buildIdeFileUri('C:\\Users\\..\\evil', 'src/App.tsx')).toBeNull();
  });
});
