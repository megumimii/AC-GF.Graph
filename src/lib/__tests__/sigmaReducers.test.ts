import { describe, expect, it, vi } from 'vitest';
import { MultiDirectedGraph } from 'graphology';
import { CATEGORY_HEX, DEFAULT_EDGE_COLOR } from '../graphLayout';
import {
  createAnimatedDashedEdgeLayer,
  DARK_LABEL_COLOR,
  DARK_SIGMA_SETTINGS,
  DARK_SIGMA_STYLES,
  reduceEdgeAttributes,
  reduceNodeAttributes,
  resolveCameraNodeTarget,
  SELECTED_EDGE_GAP_SIZE,
  SELECTED_EDGE_DASH_SIZE,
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
      dashed: 1,
    });

    const outgoingEdge = reduceEdgeAttributes(
      'e_out',
      { color: DEFAULT_EDGE_COLOR, size: 1.2 },
      'Navbar',
      'AuthService',
      'components',
      'functionalities',
      state
    );
    expect(outgoingEdge).toMatchObject({
      visibility: 'visible',
      color: '#8b5cf6',
      size: 2,
      zIndex: 2,
      dashed: 1,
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
      dashed: 0,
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

  it('preserves multi-hop Blast Radius overlay highlights even when selectedNodeId and 1-hop activeNeighbors are set', () => {
    const hop2NodeColor = '#b45309';
    const hop2EdgeColor = '#5b4699';
    const overlay = {
      nodeColorOverrides: new Map<string, string>([
        ['Navbar', '#8b5cf6'],
        ['HomePage', '#f59e0b'],
        ['AppRouter', hop2NodeColor],
      ]),
      highlightedNodeIds: new Set<string>(['Navbar', 'HomePage', 'AppRouter']),
      highlightedEdgeIds: new Set<string>(['e_hop1', 'e_hop2']),
      edgeColorOverrides: new Map<string, string>([
        ['e_hop1', '#8b5cf6'],
        ['e_hop2', hop2EdgeColor],
      ]),
      dimUnmatched: true,
    };

    const state = createBaseVisualState({
      selectedNodeId: 'Navbar',
      activeNeighbors: new Set(['Navbar', 'HomePage']),
      lensOverlay: overlay,
    });

    const rootNode = reduceNodeAttributes(
      'Navbar',
      { category: 'components', color: CATEGORY_HEX.components, label: 'Navbar' },
      state
    );
    expect(rootNode).toMatchObject({
      visibility: 'visible',
      shape: 'circle',
      color: '#8b5cf6',
      highlighted: true,
      zIndex: 2,
    });

    const hop2Input = {
      category: 'pages' as const,
      color: CATEGORY_HEX.pages,
      label: 'AppRouter',
    };
    const hop2Snapshot = { ...hop2Input };
    const hop2Node = reduceNodeAttributes('AppRouter', hop2Input, state);
    expect(hop2Node).toMatchObject({
      visibility: 'visible',
      shape: 'circle',
      color: hop2NodeColor,
      labelVisibility: 'auto',
      zIndex: 1,
    });
    expect(hop2Input).toEqual(hop2Snapshot);

    const unmatchedNode = reduceNodeAttributes(
      'UnrelatedAsset',
      { category: 'assets', color: CATEGORY_HEX.assets, label: 'logo.svg' },
      state
    );
    expect(unmatchedNode).toMatchObject({
      visibility: 'visible',
      shape: 'circle',
      color: '#222630',
      label: '',
      labelVisibility: 'hidden',
      zIndex: 0,
    });

    const hop2EdgeInput = { color: DEFAULT_EDGE_COLOR, size: 1.2 };
    const hop2EdgeSnapshot = { ...hop2EdgeInput };
    const hop2Edge = reduceEdgeAttributes(
      'e_hop2',
      hop2EdgeInput,
      'AppRouter',
      'HomePage',
      'pages',
      'pages',
      state
    );
    expect(hop2Edge).toMatchObject({
      visibility: 'visible',
      color: hop2EdgeColor,
      size: 1.8,
      depth: 'topEdges',
      zIndex: 2,
    });
    expect(hop2EdgeInput).toEqual(hop2EdgeSnapshot);

    const unmatchedEdge = reduceEdgeAttributes(
      'e_other',
      { color: DEFAULT_EDGE_COLOR, size: 1.2 },
      'Footer',
      'UnrelatedAsset',
      'components',
      'assets',
      state
    );
    expect(unmatchedEdge).toMatchObject({
      visibility: 'visible',
      color: '#181b22',
      size: 0.7,
      depth: 'edges',
      zIndex: 0,
    });
  });

  it('applies Health lens semantic fills with circular shape and retains problem fill when selected or hovered', () => {
    const state = createBaseVisualState({
      selectedNodeId: 'MissingWidget',
      hoveredNodeId: 'StaleHook',
      activeNeighbors: new Set(['MissingWidget', 'StaleHook']),
      lensOverlay: {
        nodeColorOverrides: new Map<string, string>([
          ['MissingWidget', '#ef4444'],
          ['StaleHook', '#f59e0b'],
          ['OrphanUtil', '#64748b'],
          ['ValidPage', '#22c55e'],
        ]),
        dimUnmatched: false,
      },
    });

    const selectedProblem = reduceNodeAttributes(
      'MissingWidget',
      { category: 'components', color: CATEGORY_HEX.components, label: 'MissingWidget' },
      state
    );
    expect(selectedProblem).toMatchObject({
      visibility: 'visible',
      shape: 'circle',
      color: '#ef4444',
      highlighted: true,
      backdropBorderColor: '#8b5cf6',
      zIndex: 2,
    });

    const hoveredStale = reduceNodeAttributes(
      'StaleHook',
      { category: 'functionalities', color: CATEGORY_HEX.functionalities, label: 'StaleHook' },
      state
    );
    expect(hoveredStale).toMatchObject({
      visibility: 'visible',
      shape: 'circle',
      color: '#f59e0b',
      highlighted: true,
      backdropBorderColor: '#8b5cf6',
      zIndex: 2,
    });

    const orphanNode = reduceNodeAttributes(
      'OrphanUtil',
      { category: 'functionalities', color: CATEGORY_HEX.functionalities, label: 'OrphanUtil' },
      state
    );
    expect(orphanNode).toMatchObject({
      visibility: 'visible',
      shape: 'circle',
      color: '#64748b',
      labelVisibility: 'auto',
      zIndex: 0,
    });

    const validNode = reduceNodeAttributes(
      'ValidPage',
      { category: 'pages', color: CATEGORY_HEX.pages, label: 'ValidPage' },
      state
    );
    expect(validNode).toMatchObject({
      visibility: 'visible',
      shape: 'circle',
      color: '#22c55e',
      labelVisibility: 'auto',
      zIndex: 0,
    });

    // Edge incident to selected problem node still highlights via fall-through when dimUnmatched is false
    const incidentEdge = reduceEdgeAttributes(
      'e_problem',
      { color: DEFAULT_EDGE_COLOR, size: 1.2 },
      'ValidPage',
      'MissingWidget',
      'pages',
      'components',
      state
    );
    expect(incidentEdge).toMatchObject({
      visibility: 'visible',
      color: '#8b5cf6',
      size: 2,
      zIndex: 2,
    });

    // Hidden category and Focus Mode still outrank lensOverlay
    const hiddenWithOverlay = reduceNodeAttributes(
      'MissingWidget',
      { category: 'components', color: CATEGORY_HEX.components, label: 'MissingWidget' },
      { ...state, hiddenCategories: new Set(['components']) }
    );
    expect(hiddenWithOverlay.visibility).toBe('hidden');
  });
});

describe('resolveCameraNodeTarget', () => {
  it('projects raw Graphology coordinates via toFramed into [0, 1] camera coordinates', () => {
    const graph = new MultiDirectedGraph<{ x: number; y: number }>();
    graph.addNode('CanvasToolbar', { x: -160, y: 180 });
    graph.addNode('GraphCanvas', { x: 160, y: -180 });

    const toFramed = ({ x, y }: { x: number; y: number }) => ({
      x: 0.5 + x / 360,
      y: 0.5 + y / 360,
    });

    const target = resolveCameraNodeTarget(graph, toFramed, 'CanvasToolbar');
    expect(target).not.toBeNull();
    expect(target!.x).toBeCloseTo(0.5 - 160 / 360, 6);
    expect(target!.y).toBeCloseTo(1.0, 6);
    expect(target!.x).toBeGreaterThanOrEqual(0);
    expect(target!.x).toBeLessThanOrEqual(1);
    expect(target!.y).toBeGreaterThanOrEqual(0);
    expect(target!.y).toBeLessThanOrEqual(1);
  });

  it('returns null when nodeId is missing/blank or coordinates become non-finite', () => {
    const graph = new MultiDirectedGraph<{ x: number; y: number }>();
    graph.addNode('App', { x: 40, y: -80 });
    graph.addNode('BrokenRaw', { x: Number.NaN, y: 10 });

    const toFramedSpy = vi.fn(({ x, y }: { x: number; y: number }) => ({
      x: x / 100,
      y: y / 100,
    }));

    expect(resolveCameraNodeTarget(graph, toFramedSpy, 'MissingNode')).toBeNull();
    expect(resolveCameraNodeTarget(graph, toFramedSpy, '')).toBeNull();
    expect(resolveCameraNodeTarget(graph, toFramedSpy, 'BrokenRaw')).toBeNull();
    expect(toFramedSpy).not.toHaveBeenCalled();

    expect(
      resolveCameraNodeTarget(
        graph,
        () => ({ x: Number.NaN, y: 0.5 }),
        'App'
      )
    ).toBeNull();
    expect(
      resolveCameraNodeTarget(
        graph,
        () => ({ x: 0.5, y: Number.POSITIVE_INFINITY }),
        'App'
      )
    ).toBeNull();
  });
});

describe('createAnimatedDashedEdgeLayer', () => {
  it('syncs u_dashOffset in beforeRender and keeps hover-only edges solid', () => {
    let offset = 4.5;
    const layer = createAnimatedDashedEdgeLayer(() => offset);

    expect(layer.name).toBe('animated_dash');
    expect(layer.attributes).toEqual([
      expect.objectContaining({
        name: 'a_dashed',
        size: 1,
        source: 'dashed',
        defaultValue: 0,
      }),
    ]);

    const dashSizeUniform = layer.uniforms.find((u) => u.name === 'u_dashSize');
    const gapSizeUniform = layer.uniforms.find((u) => u.name === 'u_gapSize');
    const dashOffsetUniform = layer.uniforms.find((u) => u.name === 'u_dashOffset');
    expect(dashSizeUniform?.value).toBe(SELECTED_EDGE_DASH_SIZE);
    expect(gapSizeUniform?.value).toBe(SELECTED_EDGE_GAP_SIZE);
    expect(dashOffsetUniform?.value).toBe(0);

    const hooks = layer.lifecycle?.({} as never);
    hooks?.beforeRender?.();
    expect(dashOffsetUniform?.value).toBe(4.5);

    offset = 11.25;
    hooks?.beforeRender?.();
    expect(dashOffsetUniform?.value).toBe(11.25);

    // Hover-only (no selectedNodeId) keeps edges solid (dashed: 0)
    const hoverOnlyEdge = reduceEdgeAttributes(
      'e_hover',
      { color: DEFAULT_EDGE_COLOR, size: 1.2 },
      'HomePage',
      'Navbar',
      'pages',
      'components',
      createBaseVisualState({
        hoveredNodeId: 'Navbar',
        activeNeighbors: new Set(['Navbar', 'HomePage']),
      })
    );
    expect(hoverOnlyEdge.dashed).toBe(0);
  });
});
