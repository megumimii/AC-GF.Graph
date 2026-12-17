import { describe, expect, it } from 'vitest';
import type { ProjectRegistryBundle } from '../../types/registry';
import { computeRegistryDiff } from '../registryDiff';

function makeBundle(id = 'demo'): ProjectRegistryBundle {
  return {
    project_info: {
      schema_version: 1,
      id,
      name: 'Demo Project',
      root_path: 'C:/repos/demo',
      description: 'Base description',
      languages: ['TypeScript'],
      frameworks: ['React'],
      entry_points: ['src/main.tsx'],
      directory_structure: { src: { pages: 'pages' } },
      coding_conventions: ['Strict TS'],
      architectural_decisions: ['Zero backend'],
      development_instructions: { build: 'npm run build' },
      scanner_config: { exclude_dirs: ['node_modules', 'dist'], page_dirs: ['src/pages'] },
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
          props: { title: 'string', compact: 'boolean' },
          file_status: 'valid',
        },
      },
    },
    functionalities: {
      schema_version: 1,
      category: 'functionalities',
      records: {
        useAuth: {
          id: 'useAuth',
          name: 'useAuth',
          type: 'hook',
          relevant_files: ['src/hooks/useAuth.ts'],
          file_status: 'valid',
        },
      },
    },
    stylesheets: {
      schema_version: 1,
      category: 'stylesheets',
      records: {
        app_css: {
          id: 'app_css',
          name: 'app_css',
          file_location: 'src/styles/app.css',
          css_selectors: ['.shell', '.btn'],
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
          name: 'logo_svg',
          file_location: 'src/assets/logo.svg',
          asset_type: 'svg',
          file_status: 'valid',
        },
      },
    },
  };
}

describe('computeRegistryDiff', () => {
  it('returns zero totals when current and snapshot bundles are semantically identical', () => {
    const current = makeBundle();
    const snapshot = makeBundle();
    // Reorder nested keys to prove object comparison is key-order independent
    snapshot.components.records.Navbar.props = { compact: 'boolean', title: 'string' };
    snapshot.project_info.scanner_config = {
      page_dirs: ['src/pages'],
      exclude_dirs: ['node_modules', 'dist'],
    };

    const diff = computeRegistryDiff(current, snapshot);

    expect(diff.projectInfoChangedFields).toEqual([]);
    expect(diff.totalAdded).toBe(0);
    expect(diff.totalRemoved).toBe(0);
    expect(diff.totalModified).toBe(0);
    expect(diff.totalChanges).toBe(0);
    expect(diff.categories.map((c) => c.category)).toEqual([
      'pages',
      'components',
      'functionalities',
      'stylesheets',
      'assets',
    ]);
    expect(diff.categories.every((c) => c.added === 0 && c.removed === 0 && c.modified === 0)).toBe(
      true
    );
  });

  it('computes exact added, removed, modified counts and sorted changedFields across all 6 registries', () => {
    const current = makeBundle();
    const snapshot = makeBundle();

    // project_info changes (snapshot restores earlier description & timestamp)
    snapshot.project_info.description = 'Restored snapshot description';
    snapshot.project_info.updated_at = '2026-12-16T12:00:00Z';

    // pages: 1 removed (current has SettingsPage that snapshot lacks), 1 modified (HomePage)
    current.pages.records.SettingsPage = {
      id: 'SettingsPage',
      name: 'Settings Page',
      file_location: 'src/pages/SettingsPage.tsx',
      file_status: 'valid',
    };
    snapshot.pages.records.HomePage = {
      ...snapshot.pages.records.HomePage,
      description: 'Original home page summary',
      components_used: ['Navbar', 'Footer'],
    };

    // components: 1 added (Footer present in snapshot, missing in current)
    snapshot.components.records.Footer = {
      id: 'Footer',
      name: 'Footer Component',
      file_location: 'src/components/Footer.tsx',
      file_status: 'valid',
    };

    // functionalities: 1 modified (useAuth relevant_files changed)
    snapshot.functionalities.records.useAuth = {
      ...snapshot.functionalities.records.useAuth,
      relevant_files: ['src/hooks/useAuth.ts', 'src/services/session.ts'],
    };

    // assets: 1 removed (banner_png exists only in current)
    current.assets.records.banner_png = {
      id: 'banner_png',
      name: 'banner.png',
      file_location: 'src/assets/banner.png',
      asset_type: 'png',
    };

    const diff = computeRegistryDiff(current, snapshot);

    expect(diff.projectInfoChangedFields).toEqual(['description', 'updated_at']);
    expect(diff.totalAdded).toBe(1);
    expect(diff.totalRemoved).toBe(2);
    expect(diff.totalModified).toBe(2);
    expect(diff.totalChanges).toBe(6); // 1 added + 2 removed + 2 modified + 1 project_info

    const pagesDiff = diff.categories.find((c) => c.category === 'pages')!;
    expect(pagesDiff).toMatchObject({ added: 0, removed: 1, modified: 1 });
    expect(pagesDiff.entries).toEqual([
      {
        id: 'HomePage',
        category: 'pages',
        kind: 'modified',
        changedFields: ['components_used', 'description'],
        name: 'HomePage',
      },
      {
        id: 'SettingsPage',
        category: 'pages',
        kind: 'removed',
        changedFields: [],
        name: 'Settings Page',
      },
    ]);

    const componentsDiff = diff.categories.find((c) => c.category === 'components')!;
    expect(componentsDiff).toMatchObject({ added: 1, removed: 0, modified: 0 });
    expect(componentsDiff.entries).toEqual([
      {
        id: 'Footer',
        category: 'components',
        kind: 'added',
        changedFields: [],
        name: 'Footer Component',
      },
    ]);

    const funcDiff = diff.categories.find((c) => c.category === 'functionalities')!;
    expect(funcDiff).toMatchObject({ added: 0, removed: 0, modified: 1 });
    expect(funcDiff.entries[0]?.changedFields).toEqual(['relevant_files']);

    const stylesDiff = diff.categories.find((c) => c.category === 'stylesheets')!;
    expect(stylesDiff).toMatchObject({ added: 0, removed: 0, modified: 0, entries: [] });

    const assetsDiff = diff.categories.find((c) => c.category === 'assets')!;
    expect(assetsDiff).toMatchObject({ added: 0, removed: 1, modified: 0 });
    expect(assetsDiff.entries[0]).toMatchObject({ id: 'banner_png', kind: 'removed' });
  });

  it('counts project_info differences even when all 5 collections are unchanged', () => {
    const current = makeBundle();
    const snapshot = makeBundle();
    snapshot.project_info.name = 'Old Demo Name';

    const diff = computeRegistryDiff(current, snapshot);

    expect(diff.projectInfoChangedFields).toEqual(['name']);
    expect(diff.totalAdded).toBe(0);
    expect(diff.totalRemoved).toBe(0);
    expect(diff.totalModified).toBe(0);
    expect(diff.totalChanges).toBe(1);
  });
});
