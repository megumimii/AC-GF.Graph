import { describe, expect, it } from 'vitest';
import { normalizeProjectRegistries } from '../normalizeGraph';
import type { ProjectRegistryBundle } from '../../types/registry';

function createEmptyBundle(id = 'demo-app'): ProjectRegistryBundle {
  return {
    project_info: {
      schema_version: 1,
      id,
      name: 'Demo App',
      root_path: 'C:/projects/demo-app',
      description: 'Canonical test project',
      languages: ['TypeScript'],
      frameworks: ['React'],
      entry_points: ['src/main.tsx'],
      directory_structure: {},
      coding_conventions: [],
      architectural_decisions: [],
      development_instructions: {},
      scanner_config: {
        exclude_dirs: ['node_modules', 'dist'],
        page_dirs: ['src/pages'],
        component_dirs: ['src/components'],
        functionality_dirs: ['src/hooks'],
        style_dirs: ['src/styles'],
        asset_dirs: ['src/assets'],
      },
      updated_at: '2026-12-17T00:00:00Z',
    },
    pages: { schema_version: 1, category: 'pages', records: {} },
    components: { schema_version: 1, category: 'components', records: {} },
    functionalities: { schema_version: 1, category: 'functionalities', records: {} },
    stylesheets: { schema_version: 1, category: 'stylesheets', records: {} },
    assets: { schema_version: 1, category: 'assets', records: {} },
  };
}

describe('normalizeProjectRegistries', () => {
  it('normalizes multi-registry canonical JSON, deduplicates bidirectional links, and computes exact circular radii', () => {
    const bundle = createEmptyBundle('shop-web');
    bundle.pages.records.HomePage = {
      id: 'HomePage',
      name: 'HomePage',
      file_location: 'src/pages/HomePage.tsx',
      description: 'Landing page',
      components_used: ['Navbar'],
      file_status: 'valid',
    };
    bundle.components.records.Navbar = {
      id: 'Navbar',
      name: 'Navbar',
      file_location: 'src/components/Navbar.tsx',
      description: 'Top navigation bar',
      pages_using_it: ['HomePage'],
      functionalities_used: ['useAuth'],
      associated_stylesheets: ['navbar_css'],
      assets_used: ['logo_svg'],
      external_dependencies: ['react'],
      file_status: 'valid',
    };
    bundle.functionalities.records.useAuth = {
      id: 'useAuth',
      name: 'useAuth',
      type: 'hook',
      description: 'Authentication hook',
      relevant_files: ['src/hooks/useAuth.ts'],
      components_using_it: ['Navbar'],
      file_status: 'valid',
    };
    bundle.stylesheets.records.navbar_css = {
      id: 'navbar_css',
      name: 'navbar_css',
      file_location: 'src/styles/navbar.css',
      description: 'Navbar stylesheet',
      components_affected: ['Navbar'],
      file_status: 'valid',
    };
    bundle.assets.records.logo_svg = {
      id: 'logo_svg',
      name: 'logo_svg',
      file_location: 'src/assets/logo.svg',
      asset_type: 'svg',
      components_using_it: ['Navbar'],
      file_status: 'valid',
    };

    const result = normalizeProjectRegistries(bundle);

    expect(result.issues).toEqual([]);
    expect(result.nodes.map((n) => [n.id, n.category])).toEqual([
      ['HomePage', 'pages'],
      ['Navbar', 'components'],
      ['useAuth', 'functionalities'],
      ['navbar_css', 'stylesheets'],
      ['logo_svg', 'assets'],
      ['ext:react', 'external'],
    ]);

    const edgeIds = result.edges.map((e) => e.id).sort();
    expect(edgeIds).toEqual([
      'HomePage->Navbar:uses_component',
      'Navbar->ext:react:external_dep',
      'Navbar->logo_svg:uses_asset',
      'Navbar->navbar_css:uses_stylesheet',
      'Navbar->useAuth:uses_functionality',
    ]);

    const home = result.nodes.find((n) => n.id === 'HomePage')!;
    const navbar = result.nodes.find((n) => n.id === 'Navbar')!;
    const useAuth = result.nodes.find((n) => n.id === 'useAuth')!;
    const extReact = result.nodes.find((n) => n.id === 'ext:react')!;

    expect(home.inDegree).toBe(0);
    expect(home.outDegree).toBe(1);
    expect(navbar.inDegree).toBe(1);
    expect(navbar.outDegree).toBe(4);
    expect(useAuth.inDegree).toBe(1);
    expect(useAuth.outDegree).toBe(0);
    expect(extReact.inDegree).toBe(1);
    expect(extReact.outDegree).toBe(0);
    expect(extReact.fileStatus).toBe('virtual');

    for (const node of result.nodes) {
      expect(node.radius).toBeGreaterThanOrEqual(6);
      expect(node.radius).toBeLessThanOrEqual(22);
    }

    expect(result.stats).toEqual({
      nodeCount: 6,
      edgeCount: 5,
      issueCount: 0,
      byCategory: {
        pages: 1,
        components: 1,
        functionalities: 1,
        stylesheets: 1,
        assets: 1,
        external: 1,
      },
      missingFileCount: 0,
      brokenRefCount: 0,
    });
  });

  it('deduplicates external dependencies declared in both external_dependencies and ext:-prefixed dependencies', () => {
    const bundle = createEmptyBundle('ext-dedupe');
    bundle.components.records.Button = {
      id: 'Button',
      name: 'Button',
      file_location: 'src/components/Button.tsx',
      external_dependencies: ['react'],
      dependencies: ['ext:react'],
      file_status: 'valid',
    };

    const result = normalizeProjectRegistries(bundle);
    const externalNodes = result.nodes.filter((n) => n.category === 'external');
    const externalEdges = result.edges.filter((e) => e.kind === 'external_dep');

    expect(externalNodes).toHaveLength(1);
    expect(externalNodes[0].id).toBe('ext:react');
    expect(externalEdges).toEqual([
      {
        id: 'Button->ext:react:external_dep',
        source: 'Button',
        target: 'ext:react',
        kind: 'external_dep',
      },
    ]);
  });

  it('emits broken_reference for dangling refs and missing_file for missing file_status without crashing', () => {
    const bundle = createEmptyBundle('diagnostics');
    bundle.pages.records.BrokenPage = {
      id: 'BrokenPage',
      name: 'BrokenPage',
      file_location: 'src/pages/BrokenPage.tsx',
      components_used: ['GhostComponent'],
      file_status: 'missing',
    };

    const result = normalizeProjectRegistries(bundle);

    expect(result.nodes.map((n) => n.id)).toEqual(['BrokenPage']);
    expect(result.edges).toEqual([]);
    expect(result.issues).toEqual([
      {
        type: 'missing_file',
        recordId: 'BrokenPage',
        category: 'pages',
        message: 'pages record "BrokenPage" references a missing file (src/pages/BrokenPage.tsx)',
      },
      {
        type: 'broken_reference',
        recordId: 'BrokenPage',
        category: 'pages',
        targetId: 'GhostComponent',
        message: 'pages record "BrokenPage" has unresolved uses_component reference "GhostComponent"',
      },
    ]);
    expect(result.stats.missingFileCount).toBe(1);
    expect(result.stats.brokenRefCount).toBe(1);
    expect(result.stats.issueCount).toBe(2);
  });

  it('recovers one-way reverse links, deduplicates symmetric related_stylesheets, and never mutates input', () => {
    const bundle = createEmptyBundle('reverse-and-immutability');
    bundle.pages.records.DashPage = {
      id: 'DashPage',
      name: 'DashPage',
      file_location: 'src/pages/DashPage.tsx',
      file_status: 'valid',
    };
    bundle.components.records.Sidebar = {
      id: 'Sidebar',
      name: 'Sidebar',
      file_location: 'src/components/Sidebar.tsx',
      pages_using_it: ['DashPage'],
      file_status: 'valid',
    };
    bundle.stylesheets.records.base_css = {
      id: 'base_css',
      name: 'base_css',
      file_location: 'src/styles/base.css',
      related_stylesheets: ['theme_css'],
      file_status: 'valid',
    };
    bundle.stylesheets.records.theme_css = {
      id: 'theme_css',
      name: 'theme_css',
      file_location: 'src/styles/theme.css',
      related_stylesheets: ['base_css'],
      file_status: 'valid',
    };

    Object.freeze(bundle);
    Object.freeze(bundle.pages.records.DashPage);
    Object.freeze(bundle.components.records.Sidebar);
    Object.freeze(bundle.stylesheets.records.base_css.related_stylesheets);

    const result = normalizeProjectRegistries(bundle);
    expect(result.edges.map((e) => e.id).sort()).toEqual([
      'DashPage->Sidebar:uses_component',
      'base_css<->theme_css:related_stylesheet',
    ]);
  });

  it('returns zero nodes, edges, and issues for an empty project bundle', () => {
    const bundle = createEmptyBundle('empty-proj');
    const result = normalizeProjectRegistries(bundle);

    expect(result.nodes).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(result.issues).toEqual([]);
    expect(result.stats).toEqual({
      nodeCount: 0,
      edgeCount: 0,
      issueCount: 0,
      byCategory: {
        pages: 0,
        components: 0,
        functionalities: 0,
        stylesheets: 0,
        assets: 0,
        external: 0,
      },
      missingFileCount: 0,
      brokenRefCount: 0,
    });
  });
});
