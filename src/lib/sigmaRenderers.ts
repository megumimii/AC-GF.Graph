import type { EdgeLayer } from 'sigma/rendering';
import type { Settings } from 'sigma/settings';
import type {
  EdgeDisplayData,
  NodeDisplayData,
  StylesDeclaration,
} from 'sigma/types';
import type { SigmaEdgeAttributes, SigmaNodeAttributes } from './graphLayout';
import type { NodeCategory } from '../types/registry';
import type { GraphLensOverlay } from '../types/telemetry';

export interface GraphVisualState {
  hiddenCategories: ReadonlySet<NodeCategory>;
  selectedNodeId: string | null;
  hoveredNodeId: string | null;
  activeNeighbors: ReadonlySet<string> | null;
  focusNodeIds: ReadonlySet<string> | null;
  focusEdgeIds: ReadonlySet<string> | null;
  lensOverlay?: GraphLensOverlay | null;
}

export interface NodeReducerInput {
  category: NodeCategory;
  color: string;
  label?: string | null;
}

export interface EdgeReducerInput {
  color: string;
  size: number;
}

export type ReducedEdgeDisplayData = Partial<EdgeDisplayData> & {
  dashed?: number;
};

const GL_FLOAT = 0x1406;
export const SELECTED_EDGE_DASH_SIZE = 8;
export const SELECTED_EDGE_GAP_SIZE = 5;
export const SELECTED_EDGE_DASH_CYCLE =
  SELECTED_EDGE_DASH_SIZE + SELECTED_EDGE_GAP_SIZE;
export const SELECTED_EDGE_DASH_SPEED_PX_PER_SEC = 28;

const ACCENT_PURPLE = '#8b5cf6';
const DARK_PANEL = '#14161b';
const TEXT_OFF_WHITE = '#f1f3f7';
const DIMMED_NODE = '#222630';
const DIMMED_EDGE = '#181b22';

export const DARK_LABEL_MARGIN = 6;
export const DARK_LABEL_COLOR = TEXT_OFF_WHITE;

/**
 * Dark obsidian Sigma v4 style rules: off-white labels on #090a0c stage
 * and matte charcoal + #8b5cf6 purple-ring hover/selection pills.
 */
export const DARK_SIGMA_STYLES: StylesDeclaration<
  SigmaNodeAttributes,
  SigmaEdgeAttributes
> = {
  stage: {
    background: '#090a0c',
  },
  nodes: {
    shape: 'circle',
    x: { attribute: 'x' },
    y: { attribute: 'y' },
    size: { attribute: 'size', defaultValue: 8 },
    color: { attribute: 'color', defaultValue: '#94a3b8' },
    label: { attribute: 'label' },
    labelColor: TEXT_OFF_WHITE,
    labelSize: 12,
    labelPosition: 'right',
    backdropColor: DARK_PANEL,
    backdropBorderColor: ACCENT_PURPLE,
    backdropBorderWidth: 1.5,
    backdropPadding: 5,
    backdropCornerRadius: 6,
    backdropLabelPadding: 6,
    backdropShadowColor: 'rgba(0, 0, 0, 0.65)',
    backdropShadowBlur: 10,
    backdropArea: 'both',
  },
  edges: {
    size: { attribute: 'size', defaultValue: 1.2 },
    color: { attribute: 'color', defaultValue: '#2e3342' },
    head: 'arrow',
    visibility: 'visible',
    depth: 'edges',
  },
};

export const DARK_SIGMA_SETTINGS: Partial<Settings> = {
  renderLabels: true,
  labelRenderedSizeThreshold: 8,
  labelDensity: 0.07,
  labelGridCellSize: 120,
  minNodeSize: 4,
  minEdgeThickness: 1.2,
  stagePadding: 36,
  autoRescale: 'once',
  allowInvalidContainer: true,
  enableEdgeEvents: false,
  enableCameraRotation: false,
  enableCameraMouseRotation: false,
};

/**
 * Pure Sigma v4 node reducer computing visibility, dimming, and purple focus/hover
 * emphasis without mutating canonical Graphology or registry attributes.
 */
export function reduceNodeAttributes(
  nodeId: string,
  data: NodeReducerInput,
  state: GraphVisualState
): Partial<NodeDisplayData> {
  if (
    state.hiddenCategories.has(data.category) ||
    (state.focusNodeIds !== null && !state.focusNodeIds.has(nodeId))
  ) {
    return {
      visibility: 'hidden',
      labelVisibility: 'hidden',
      backdropVisibility: 'hidden',
    };
  }

  const overlayColor = state.lensOverlay?.nodeColorOverrides?.get(nodeId);

  if (nodeId === state.selectedNodeId) {
    return {
      visibility: 'visible',
      shape: 'circle',
      color: overlayColor ?? ACCENT_PURPLE,
      highlighted: true,
      labelColor: TEXT_OFF_WHITE,
      labelVisibility: 'visible',
      backdropVisibility: 'visible',
      backdropColor: DARK_PANEL,
      backdropBorderColor: ACCENT_PURPLE,
      backdropBorderWidth: 1.5,
      depth: 'topNodes',
      labelDepth: 'topNodes',
      zIndex: 2,
    };
  }

  if (nodeId === state.hoveredNodeId) {
    return {
      visibility: 'visible',
      shape: 'circle',
      color: overlayColor ?? data.color,
      highlighted: true,
      labelColor: TEXT_OFF_WHITE,
      labelVisibility: 'visible',
      backdropVisibility: 'visible',
      backdropColor: DARK_PANEL,
      backdropBorderColor: ACCENT_PURPLE,
      backdropBorderWidth: 1.5,
      depth: 'topNodes',
      labelDepth: 'topNodes',
      zIndex: 2,
    };
  }

  if (state.lensOverlay) {
    const isHighlighted = state.lensOverlay.highlightedNodeIds?.has(nodeId) ?? false;
    if (state.lensOverlay.dimUnmatched && !isHighlighted) {
      return {
        visibility: 'visible',
        shape: 'circle',
        color: DIMMED_NODE,
        label: '',
        labelVisibility: 'hidden',
        backdropVisibility: 'hidden',
        highlighted: false,
        depth: 'nodes',
        labelDepth: 'nodes',
        zIndex: 0,
      };
    }

    return {
      visibility: 'visible',
      shape: 'circle',
      color: overlayColor ?? data.color,
      labelColor: TEXT_OFF_WHITE,
      labelVisibility: 'auto',
      backdropVisibility: 'hidden',
      highlighted: false,
      depth: isHighlighted ? 'topNodes' : 'nodes',
      labelDepth: isHighlighted ? 'topNodes' : 'nodes',
      zIndex: isHighlighted ? 1 : 0,
    };
  }

  const hasActiveNode = state.hoveredNodeId !== null || state.selectedNodeId !== null;
  if (hasActiveNode && state.activeNeighbors !== null) {
    if (!state.activeNeighbors.has(nodeId)) {
      return {
        visibility: 'visible',
        shape: 'circle',
        color: DIMMED_NODE,
        label: '',
        labelVisibility: 'hidden',
        backdropVisibility: 'hidden',
        highlighted: false,
        depth: 'nodes',
        labelDepth: 'nodes',
        zIndex: 0,
      };
    }

    return {
      visibility: 'visible',
      shape: 'circle',
      color: data.color,
      labelColor: TEXT_OFF_WHITE,
      labelVisibility: 'auto',
      backdropVisibility: 'hidden',
      highlighted: false,
      depth: 'topNodes',
      labelDepth: 'topNodes',
      zIndex: 1,
    };
  }

  return {
    visibility: 'visible',
    shape: 'circle',
    color: data.color,
    labelColor: TEXT_OFF_WHITE,
    labelVisibility: 'auto',
    backdropVisibility: 'hidden',
    highlighted: false,
    depth: 'nodes',
    labelDepth: 'nodes',
    zIndex: 0,
  };
}

/**
 * Custom Sigma v4 edge layer that renders normal edges solid and animates
 * directional marching dashes along edges marked with `dashed: 1`.
 */
export function createAnimatedDashedEdgeLayer(
  getDashOffset: () => number
): EdgeLayer {
  const dashOffsetUniform = {
    name: 'u_dashOffset',
    type: 'float' as const,
    value: 0,
  };

  return {
    name: 'animated_dash',
    glsl: /* glsl */ `
vec4 layer_animated_dash(EdgeContext ctx) {
  vec4 baseColor = v_color;
  if (v_dashed < 0.5) {
    return baseColor;
  }
  // Keep arrowhead extremity solid for crisp directional readability
  if (v_zone > 1.5) {
    return baseColor;
  }

  float pixelToWorld = u_correctionRatio / u_sizeRatio;
  float dashSize = u_dashSize * pixelToWorld;
  float gapSize = u_gapSize * pixelToWorld;
  float patternLength = dashSize + gapSize;
  if (patternLength <= 0.0) {
    return baseColor;
  }

  float dashOffset = u_dashOffset * pixelToWorld;
  float posInPattern = mod(ctx.distanceFromSource - dashOffset, patternLength);
  float longFromCenter =
    mod(posInPattern - dashSize * 0.5 + patternLength * 0.5, patternLength) - patternLength * 0.5;
  float sdf = dashSize * 0.5 - abs(longFromCenter);
  float dashAlpha = smoothstep(-ctx.aaWidth, ctx.aaWidth, sdf);
  return vec4(baseColor.rgb, baseColor.a * dashAlpha);
}
`,
    uniforms: [
      { name: 'u_dashSize', type: 'float', value: SELECTED_EDGE_DASH_SIZE },
      { name: 'u_gapSize', type: 'float', value: SELECTED_EDGE_GAP_SIZE },
      dashOffsetUniform,
    ],
    attributes: [
      {
        name: 'a_dashed',
        size: 1,
        type: GL_FLOAT,
        source: 'dashed',
        defaultValue: 0,
      },
    ],
    lifecycle: () => ({
      beforeRender: () => {
        dashOffsetUniform.value = getDashOffset();
      },
    }),
  };
}

/**
 * Pure Sigma v4 edge reducer hiding edges on hidden categories or outside Focus Mode
 * and highlighting active incident connections in restrained purple.
 */
export function reduceEdgeAttributes(
  edgeId: string,
  data: EdgeReducerInput,
  source: string,
  target: string,
  sourceCategory: NodeCategory,
  targetCategory: NodeCategory,
  state: GraphVisualState
): ReducedEdgeDisplayData {
  if (
    state.hiddenCategories.has(sourceCategory) ||
    state.hiddenCategories.has(targetCategory) ||
    (state.focusEdgeIds !== null && !state.focusEdgeIds.has(edgeId))
  ) {
    return {
      visibility: 'hidden',
      dashed: 0,
    };
  }

  const touchesSelected =
    state.selectedNodeId !== null &&
    (source === state.selectedNodeId || target === state.selectedNodeId);

  if (state.lensOverlay) {
    const hasEdgeOverride = state.lensOverlay.edgeColorOverrides?.has(edgeId) ?? false;
    const isHighlightedEdge = state.lensOverlay.highlightedEdgeIds?.has(edgeId) ?? false;
    if (hasEdgeOverride || isHighlightedEdge) {
      return {
        visibility: 'visible',
        color: state.lensOverlay.edgeColorOverrides?.get(edgeId) ?? ACCENT_PURPLE,
        size: 1.8,
        depth: 'topEdges',
        zIndex: 2,
        dashed: touchesSelected ? 1 : 0,
      };
    }
    if (state.lensOverlay.dimUnmatched) {
      return {
        visibility: 'visible',
        color: DIMMED_EDGE,
        size: 0.7,
        depth: 'edges',
        zIndex: 0,
        dashed: 0,
      };
    }
  }

  const touchesHovered =
    state.hoveredNodeId !== null &&
    (source === state.hoveredNodeId || target === state.hoveredNodeId);

  if (touchesSelected || touchesHovered) {
    return {
      visibility: 'visible',
      color: ACCENT_PURPLE,
      size: 2,
      depth: 'topEdges',
      zIndex: 2,
      dashed: touchesSelected ? 1 : 0,
    };
  }

  const hasActiveNode = state.selectedNodeId !== null || state.hoveredNodeId !== null;
  if (hasActiveNode) {
    return {
      visibility: 'visible',
      color: DIMMED_EDGE,
      size: 0.7,
      depth: 'edges',
      zIndex: 0,
      dashed: 0,
    };
  }

  return {
    visibility: 'visible',
    color: data.color,
    size: data.size,
    depth: 'edges',
    zIndex: 0,
    dashed: 0,
  };
}

/**
 * Resolves a node's camera coordinates in normalized [0, 1] framed space directly
 * from canonical Graphology node attributes instead of Sigma's mutable display
 * cache, which temporarily holds raw coordinates while scheduleRefresh() is pending.
 */
export function resolveCameraNodeTarget(
  graph: {
    hasNode: (id: string) => boolean;
    getNodeAttributes: (id: string) => { x: number; y: number };
  },
  toFramed: (coords: { x: number; y: number }) => { x: number; y: number },
  nodeId: string
): { x: number; y: number } | null {
  if (!nodeId || !graph.hasNode(nodeId)) return null;
  const attrs = graph.getNodeAttributes(nodeId);
  if (!Number.isFinite(attrs.x) || !Number.isFinite(attrs.y)) return null;
  const framed = toFramed({ x: attrs.x, y: attrs.y });
  if (!Number.isFinite(framed.x) || !Number.isFinite(framed.y)) return null;
  return { x: framed.x, y: framed.y };
}
