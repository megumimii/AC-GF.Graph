import { describe, expect, it } from 'vitest';
import { CATEGORY_HEX, DEFAULT_EDGE_COLOR } from '../graphLayout';
import {
  DARK_LABEL_COLOR,
  DARK_SIGMA_SETTINGS,
  DARK_SIGMA_STYLES,
  reduceEdgeAttributes,
  reduceNodeAttributes,
  type GraphVisualState,
} from '../sigmaRenderers';

function createBaseVisualState(overrides: Partial<GraphVisualState> = {}): GraphVisualState {
  return {
    hiddenCategories: new Set(),
    selectedNodeId: null,
    hoveredNodeId: null,
    activeNeighbors: null,
    focusNodeIds: null,
    focusEdgeIds: null,
    ...overrides,
  };
}

describe('sigmaRenderers dark-mode circular configuration', () => {
  it('enforces circular nodes, #090a0c stage, off-white labels, and #14161b/#8b5cf6 backdrop', () => {
    expect(DARK_LABEL_COLOR).toBe('#f1f3f7');
    expect(DARK_SIGMA_SETTINGS.renderLabels).toBe(true);
    expect(DARK_SIGMA_STYLES.stage).toEqual({ background: '#090a0c' });
    expect(DARK_SIGMA_STYLES.nodes).toMatchObject({
      shape: 'circle',
      labelColor: '#f1f3f7',
      backdropColor: '#14161b',
      backdropBorderColor: '#8b5cf6',
      backdropArea: 'both',
    });
    expect(DARK_SIGMA_STYLES.edges).toMatchObject({
      head: 'arrow',
      visibility: 'visible',
    });
  });
});

describe('reduceNodeAttributes & reduceEdgeAttributes', () => {
  it('hides filtered category nodes and any edges incident to them', () => {
    const state = createBaseVisualState({
      hiddenCategories: new Set(['external']),
    });

    const extResult = reduceNodeAttributes(
      'ext:react',
      { category: 'external', color: CATEGORY_HEX.external, label: 'react' },
      state
    );
    expect(extResult.visibility).toBe('hidden');

    const compResult = reduceNodeAttributes(
      'Navbar',
      { category: 'components', color: CATEGORY_HEX.components, label: 'Navbar' },
      state
    );
    expect(compResult.visibility).toBe('visible');
    expect(compResult.shape).toBe('circle');
    expect(compResult.color).toBe(CATEGORY_HEX.components);

    const extEdge = reduceEdgeAttributes(
      'e_ext',
      { color: DEFAULT_EDGE_COLOR, size: 1.2 },
      'Navbar',
      'ext:react',
      'components',
      'external',
      state
    );
    expect(extEdge.visibility).toBe('hidden');

    const internalEdge = reduceEdgeAttributes(
      'e_int',
      { color: DEFAULT_EDGE_COLOR, size: 1.2 },
      'HomePage',
      'Navbar',
      'pages',
      'components',
      state
    );
    expect(internalEdge.visibility).toBe('visible');
  });

  it('applies purple highlight to selected node and incident edges while dimming unrelated items', () => {
    const state = createBaseVisualState({
      selectedNodeId: 'Navbar',
      activeNeighbors: new Set(['Navbar', 'HomePage']),
    });

    const selected = reduceNodeAttributes(
      'Navbar',
      { category: 'components', color: CATEGORY_HEX.components, label: 'Navbar' },
      state
    );
    expect(selected).toMatchObject({
      visibility: 'visible',
      shape: 'circle',
      color: '#8b5cf6',
      highlighted: true,
      labelColor: '#f1f3f7',
      labelVisibility: 'visible',
      backdropVisibility: 'visible',
      backdropColor: '#14161b',
      backdropBorderColor: '#8b5cf6',
      zIndex: 2,
    });

    const neighbor = reduceNodeAttributes(
      'HomePage',
      { category: 'pages', color: CATEGORY_HEX.pages, label: 'HomePage' },
      state
    );
    expect(neighbor).toMatchObject({
      visibility: 'visible',
      shape: 'circle',
      color: CATEGORY_HEX.pages,
      zIndex: 1,
    });

    const unrelated = reduceNodeAttributes(
      'Footer',
      { category: 'components', color: CATEGORY_HEX.components, label: 'Footer' },
      state
    );
    expect(unrelated).toMatchObject({
      visibility: 'visible',
      shape: 'circle',
      color: '#222630',
      label: '',
      labelVisibility: 'hidden',
      zIndex: 0,
    });

    const activeEdge = reduceEdgeAttributes(
      'e1',
      { color: DEFAULT_EDGE_COLOR, size: 1.2 },
      'HomePage',
      'Navbar',
      'pages',
      'components',
      state
    );
    expect(activeEdge).toMatchObject({
      visibility: 'visible',
      color: '#8b5cf6',
      size: 2,
      zIndex: 2,
    });

    const dimmedEdge = reduceEdgeAttributes(
      'e2',
      { color: DEFAULT_EDGE_COLOR, size: 1.2 },
      'SettingsPage',
      'Footer',
      'pages',
      'components',
      state
    );
    expect(dimmedEdge).toMatchObject({
      visibility: 'visible',
      color: '#181b22',
      size: 0.7,
      zIndex: 0,
    });
  });

  it('shows dark charcoal pill and purple border ring on hovered circular node', () => {
    const state = createBaseVisualState({
      hoveredNodeId: 'AuthService',
      activeNeighbors: new Set(['AuthService']),
    });

    const hovered = reduceNodeAttributes(
      'AuthService',
      { category: 'functionalities', color: CATEGORY_HEX.functionalities, label: 'AuthService' },
      state
    );
    expect(hovered).toMatchObject({
      visibility: 'visible',
      shape: 'circle',
      color: CATEGORY_HEX.functionalities,
      highlighted: true,
      labelVisibility: 'visible',
      backdropVisibility: 'visible',
      backdropColor: '#14161b',
      backdropBorderColor: '#8b5cf6',
      zIndex: 2,
    });
  });

  it('isolates Focus Mode neighborhood nodes and edges while hiding non-focus items', () => {
    const state = createBaseVisualState({
      selectedNodeId: 'HomePage',
      activeNeighbors: new Set(['HomePage', 'Navbar']),
      focusNodeIds: new Set(['HomePage', 'Navbar']),
      focusEdgeIds: new Set(['e1']),
    });

    expect(
      reduceNodeAttributes(
        'HomePage',
        { category: 'pages', color: CATEGORY_HEX.pages, label: 'HomePage' },
        state
      ).visibility
    ).toBe('visible');

    expect(
      reduceNodeAttributes(
        'Navbar',
        { category: 'components', color: CATEGORY_HEX.components, label: 'Navbar' },
        state
      ).visibility
    ).toBe('visible');

    expect(
      reduceNodeAttributes(
        'Footer',
        { category: 'components', color: CATEGORY_HEX.components, label: 'Footer' },
        state
      ).visibility
    ).toBe('hidden');

    expect(
      reduceEdgeAttributes(
        'e1',
        { color: DEFAULT_EDGE_COLOR, size: 1.2 },
        'HomePage',
        'Navbar',
        'pages',
        'components',
        state
      ).visibility
    ).toBe('visible');

    expect(
      reduceEdgeAttributes(
        'e2',
        { color: DEFAULT_EDGE_COLOR, size: 1.2 },
        'HomePage',
        'Footer',
        'pages',
        'components',
        state
      ).visibility
    ).toBe('hidden');
  });

  it('preserves canonical category color and visibility in default state without mutating inputs', () => {
    const state = createBaseVisualState();
    const nodeInput = {
      category: 'stylesheets' as const,
      color: CATEGORY_HEX.stylesheets,
      label: 'tokens.css',
    };
    const edgeInput = {
      color: DEFAULT_EDGE_COLOR,
      size: 1.2,
    };

    const nodeCopy = { ...nodeInput };
    const edgeCopy = { ...edgeInput };

    const reducedNode = reduceNodeAttributes('tokens.css', nodeInput, state);
    const reducedEdge = reduceEdgeAttributes(
      'e_style',
      edgeInput,
      'Navbar',
      'tokens.css',
      'components',
      'stylesheets',
      state
    );

    expect(reducedNode).toMatchObject({
      visibility: 'visible',
      shape: 'circle',
      color: CATEGORY_HEX.stylesheets,
      labelColor: '#f1f3f7',
      highlighted: false,
      backdropVisibility: 'hidden',
      zIndex: 0,
    });
    expect(reducedEdge).toMatchObject({
      visibility: 'visible',
      color: DEFAULT_EDGE_COLOR,
      size: 1.2,
      zIndex: 0,
    });

    expect(nodeInput).toEqual(nodeCopy);
    expect(edgeInput).toEqual(edgeCopy);
  });
});
