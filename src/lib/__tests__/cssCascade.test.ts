import { describe, expect, it } from 'vitest';
import { CATEGORY_HEX } from '../graphLayout';
import { normalizeProjectRegistries } from '../normalizeGraph';
import { analyzeCssCascade, buildCssCascadeOverlay } from '../cssCascade';
import type { ProjectRegistryBundle } from '../../types/registry';

function createBaseBundle(): ProjectRegistryBundle {
  return {
    project_info: {
      schema_version: 1,
      id: 'css-test',
      name: 'CSS Test Project',
      root_path: 'C:/projects/css-test',
      description: 'Test bundle for CSS cascade analysis',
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
    pages: { schema_version: 1, category: 'pages', records: {} },
    components: { schema_version: 1, category: 'components', records: {} },
    functionalities: { schema_version: 1, category: 'functionalities', records: {} },
    stylesheets: { schema_version: 1, category: 'stylesheets', records: {} },
    assets: { schema_version: 1, category: 'assets', records: {} },
  };
}

describe('cssCascade', () => {
  it('links explicit components_affected, pages_affected, and uses_stylesheet edges', () => {
    const bundle = createBaseBundle();
    bundle.pages.records.HomePage = {
      id: 'HomePage',
      name: 'HomePage',
      file_location: 'src/pages/HomePage.tsx',
      stylesheets_used: ['layout_css'],
      file_status: 'valid',
    };
    bundle.components.records.Card = {
      id: 'Card',
      name: 'Card',
      file_location: 'src/components/Card.tsx',
      associated_stylesheets: ['card_css'],
      file_status: 'valid',
    };
    bundle.stylesheets.records.layout_css = {
      id: 'layout_css',
      name: 'layout.css',
      file_location: 'src/styles/layout.css',
      pages_affected: ['HomePage'],
      related_stylesheets: ['card_css'],
      css_selectors: ['.layout-grid'],
      file_status: 'valid',
    };
    bundle.stylesheets.records.card_css = {
      id: 'card_css',
      name: 'card.css',
      file_location: 'src/styles/card.css',
      components_affected: ['Card'],
      css_selectors: ['.card-shell'],
      file_status: 'valid',
    };

    const graph = normalizeProjectRegistries(bundle);
    const analysis = analyzeCssCascade(graph);

    const layoutProfile = analysis.stylesheets.find((s) => s.id === 'layout_css');
    const cardProfile = analysis.stylesheets.find((s) => s.id === 'card_css');
    expect(layoutProfile?.explicitAffectedIds).toEqual(['HomePage']);
    expect(layoutProfile?.inferredAffectedIds).toEqual([]);
    expect(layoutProfile?.relatedStylesheetIds).toEqual(['card_css']);
    expect(cardProfile?.explicitAffectedIds).toEqual(['Card']);

    const overlay = buildCssCascadeOverlay(graph, analysis, {
      kind: 'stylesheet',
      stylesheetId: 'layout_css',
    });
    expect(overlay).not.toBeNull();
    expect(overlay?.dimUnmatched).toBe(true);
    expect(overlay?.nodeColorOverrides?.get('layout_css')).toBe('#8b5cf6');
    expect(overlay?.nodeColorOverrides?.get('card_css')).toBe('#f472b6');
    expect(overlay?.nodeColorOverrides?.get('HomePage')).toBe(CATEGORY_HEX.pages);
    expect(overlay?.highlightedEdgeIds?.has('HomePage->layout_css:uses_stylesheet')).toBe(true);
    expect(overlay?.highlightedEdgeIds?.has('card_css<->layout_css:related_stylesheet')).toBe(true);
  });

  it('infers affected components for global CSS with empty components_affected without duplicating explicit refs', () => {
    const bundle = createBaseBundle();
    bundle.components.records.TopBar = {
      id: 'TopBar',
      name: 'TopBar',
      file_location: 'src/components/TopBar.tsx',
      css_classes: ['ag-btn', 'ag-topbar'],
      css_variables: ['--accent-purple'],
      file_status: 'valid',
    };
    bundle.components.records.ExplicitBtn = {
      id: 'ExplicitBtn',
      name: 'ExplicitBtn',
      file_location: 'src/components/ExplicitBtn.tsx',
      associated_stylesheets: ['workbench_css'],
      css_classes: ['ag-btn'],
      css_variables: ['--accent-purple'],
      file_status: 'valid',
    };
    bundle.components.records.UnrelatedModal = {
      id: 'UnrelatedModal',
      name: 'UnrelatedModal',
      file_location: 'src/components/UnrelatedModal.tsx',
      css_classes: ['modal-backdrop'],
      file_status: 'valid',
    };
    bundle.stylesheets.records.tokens_css = {
      id: 'tokens_css',
      name: 'tokens.css',
      file_location: 'src/styles/tokens.css',
      components_affected: [],
      pages_affected: [],
      css_variables: ['--accent-purple', '--bg-canvas'],
      css_selectors: [':root'],
      file_status: 'valid',
    };
    bundle.stylesheets.records.workbench_css = {
      id: 'workbench_css',
      name: 'workbench.css',
      file_location: 'src/styles/workbench.css',
      components_affected: [],
      pages_affected: [],
      css_variables: ['--accent-purple'],
      css_selectors: ['.ag-btn:hover', ':root'],
      file_status: 'valid',
    };

    const graph = normalizeProjectRegistries(bundle);
    const analysis = analyzeCssCascade(graph);

    const tokensProfile = analysis.stylesheets.find((s) => s.id === 'tokens_css');
    const workbenchProfile = analysis.stylesheets.find((s) => s.id === 'workbench_css');

    expect(tokensProfile?.explicitAffectedIds).toEqual([]);
    expect(tokensProfile?.inferredAffectedIds).toEqual(['ExplicitBtn', 'TopBar']);

    expect(workbenchProfile?.explicitAffectedIds).toEqual(['ExplicitBtn']);
    // ExplicitBtn is already explicit, so inferredAffectedIds excludes it
    expect(workbenchProfile?.inferredAffectedIds).toEqual(['TopBar']);
    expect(workbenchProfile?.allAffectedIds).toEqual(['ExplicitBtn', 'TopBar']);

    const varOverlay = buildCssCascadeOverlay(graph, analysis, {
      kind: 'variable',
      variable: '--accent-purple',
    });
    expect(varOverlay?.highlightedNodeIds).toEqual(
      new Set(['tokens_css', 'workbench_css', 'ExplicitBtn', 'TopBar'])
    );
    expect(varOverlay?.highlightedNodeIds?.has('UnrelatedModal')).toBe(false);
    expect(varOverlay?.nodeColorOverrides?.get('TopBar')).toBe(CATEGORY_HEX.components);
  });

  it('distinguishes selector_collision, shared_variable, and explicit_override', () => {
    const bundle = createBaseBundle();
    bundle.components.records.ActionBtn = {
      id: 'ActionBtn',
      name: 'ActionBtn',
      file_location: 'src/components/ActionBtn.tsx',
      css_classes: ['ag-btn'],
      css_variables: ['--accent-purple'],
      file_status: 'valid',
    };
    bundle.stylesheets.records.tokens_css = {
      id: 'tokens_css',
      name: 'tokens.css',
      file_location: 'src/styles/tokens.css',
      css_variables: ['--accent-purple'],
      css_selectors: [':root', '.ag-btn'],
      potential_overrides: ['.ag-btn background-color overridden by dark theme'],
      file_status: 'valid',
    };
    bundle.stylesheets.records.workbench_css = {
      id: 'workbench_css',
      name: 'workbench.css',
      file_location: 'src/styles/workbench.css',
      css_variables: ['--accent-purple'],
      css_selectors: [':root', '.ag-btn'],
      file_status: 'valid',
    };

    const graph = normalizeProjectRegistries(bundle);
    const analysis = analyzeCssCascade(graph);

    const explicit = analysis.overrides.filter((o) => o.kind === 'explicit_override');
    const collisions = analysis.overrides.filter((o) => o.kind === 'selector_collision');
    const sharedVars = analysis.overrides.filter((o) => o.kind === 'shared_variable');

    expect(explicit).toHaveLength(1);
    expect(explicit[0].stylesheetIds).toEqual(['tokens_css']);

    // :root is trivial boilerplate and should NOT be reported as a collision, while .ag-btn IS
    expect(collisions.map((c) => c.token)).toEqual(['.ag-btn']);
    expect(collisions[0].stylesheetIds).toEqual(['tokens_css', 'workbench_css']);
    expect(collisions[0].affectedNodeIds).toEqual(['ActionBtn']);

    expect(sharedVars.map((v) => v.token)).toEqual(['--accent-purple']);
    expect(sharedVars[0].stylesheetIds).toEqual(['tokens_css', 'workbench_css']);

    const collisionOverlay = buildCssCascadeOverlay(graph, analysis, {
      kind: 'override',
      id: collisions[0].id,
    });
    expect(collisionOverlay?.nodeColorOverrides?.get('tokens_css')).toBe('#f59e0b');
    expect(collisionOverlay?.nodeColorOverrides?.get('workbench_css')).toBe('#f59e0b');
    expect(collisionOverlay?.nodeColorOverrides?.get('ActionBtn')).toBe(CATEGORY_HEX.components);
  });

  it('returns empty analysis and null overlay when no stylesheets exist or selection is missing', () => {
    const bundle = createBaseBundle();
    bundle.components.records.Solo = {
      id: 'Solo',
      name: 'Solo',
      file_location: 'src/components/Solo.tsx',
      file_status: 'valid',
    };

    const emptyGraph = normalizeProjectRegistries(bundle);
    const snapshot = structuredClone(emptyGraph);
    const analysis = analyzeCssCascade(emptyGraph);

    expect(emptyGraph).toEqual(snapshot);
    expect(analysis).toEqual({
      stylesheets: [],
      variables: [],
      selectors: [],
      overrides: [],
    });
    expect(buildCssCascadeOverlay(emptyGraph, analysis, { kind: 'all' })).toBeNull();

    bundle.stylesheets.records.base_css = {
      id: 'base_css',
      name: 'base.css',
      file_location: 'src/base.css',
      file_status: 'valid',
    };
    const withStyle = normalizeProjectRegistries(bundle);
    const withStyleAnalysis = analyzeCssCascade(withStyle);
    expect(
      buildCssCascadeOverlay(withStyle, withStyleAnalysis, {
        kind: 'stylesheet',
        stylesheetId: 'nonexistent_css',
      })
    ).toBeNull();
    expect(
      buildCssCascadeOverlay(withStyle, withStyleAnalysis, { kind: 'all' })?.dimUnmatched
    ).toBe(true);
  });
});
