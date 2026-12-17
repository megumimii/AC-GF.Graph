import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import Sigma from 'sigma';
import {
  extremityArrow,
  layerFill,
  pathLine,
  pathLoop,
  sdfCircle,
} from 'sigma/rendering';
import type { PrimitivesDeclaration } from 'sigma/types';
import {
  buildGraphologyGraph,
  type LayoutMode,
  type SigmaEdgeAttributes,
  type SigmaNodeAttributes,
} from '../lib/graphLayout';
import { computeNeighborhood } from '../lib/graphQuery';
import {
  createAnimatedDashedEdgeLayer,
  DARK_LABEL_COLOR,
  DARK_LABEL_MARGIN,
  DARK_SIGMA_SETTINGS,
  DARK_SIGMA_STYLES,
  reduceEdgeAttributes,
  reduceNodeAttributes,
  resolveCameraNodeTarget,
  SELECTED_EDGE_DASH_CYCLE,
  SELECTED_EDGE_DASH_SPEED_PX_PER_SEC,
  type GraphVisualState,
} from '../lib/sigmaRenderers';
import type { NodeCategory, NormalizedGraph } from '../types/registry';
import type { GraphLensOverlay } from '../types/telemetry';

export interface GraphCanvasHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  fitView: () => void;
  focusNode: (nodeId: string) => void;
}

export interface GraphCanvasProps {
  normalizedGraph: NormalizedGraph;
  layoutMode: LayoutMode;
  hiddenCategories: ReadonlySet<NodeCategory>;
  selectedNodeId: string | null;
  focusDepth: null | 1 | 2;
  lensOverlay?: GraphLensOverlay | null;
  onSelectNode: (nodeId: string | null) => void;
  onToggleFocusNode: (nodeId: string) => void;
}

type SigmaInstance = Sigma<SigmaNodeAttributes, SigmaEdgeAttributes>;

function createDarkSigmaPrimitives(
  getDashOffset: () => number
): PrimitivesDeclaration {
  return {
    nodes: {
      shapes: [sdfCircle()],
      layers: [layerFill()],
      label: {
        margin: DARK_LABEL_MARGIN,
        color: DARK_LABEL_COLOR,
      },
      backdrop: {},
    },
    edges: {
      paths: [pathLine(), pathLoop()],
      extremities: [extremityArrow({ lengthRatio: 3.2, widthRatio: 1.5, margin: 1 })],
      layers: [createAnimatedDashedEdgeLayer(getDashOffset)],
      defaultHead: 'arrow',
    },
    depthLayers: ['edges', 'topEdges', 'nodes', 'topNodes'] as const,
  };
}

function buildAdjacencyLookup(normalizedGraph: NormalizedGraph): Map<string, Set<string>> {
  const adjacency = new Map<string, Set<string>>();

  const addNeighbor = (from: string, to: string) => {
    let set = adjacency.get(from);
    if (!set) {
      set = new Set<string>();
      adjacency.set(from, set);
    }
    set.add(to);
  };

  for (const node of normalizedGraph.nodes) {
    adjacency.set(node.id, new Set<string>([node.id]));
  }

  for (const edge of normalizedGraph.edges) {
    addNeighbor(edge.source, edge.target);
    addNeighbor(edge.target, edge.source);
  }

  return adjacency;
}

export const GraphCanvas = forwardRef<GraphCanvasHandle, GraphCanvasProps>(
  function GraphCanvas(
    {
      normalizedGraph,
      layoutMode,
      hiddenCategories,
      selectedNodeId,
      focusDepth,
      lensOverlay = null,
      onSelectNode,
      onToggleFocusNode,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const sigmaRef = useRef<SigmaInstance | null>(null);
    const dashOffsetRef = useRef(0);
    const hasInitialVisualSyncRef = useRef(false);
    const mountedSignatureRef = useRef<{
      graph: NormalizedGraph;
      layoutMode: LayoutMode;
      projectId: string;
    } | null>(null);

    const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);

    const onSelectNodeRef = useRef(onSelectNode);
    onSelectNodeRef.current = onSelectNode;

    const onToggleFocusNodeRef = useRef(onToggleFocusNode);
    onToggleFocusNodeRef.current = onToggleFocusNode;

    const adjacencyLookup = useMemo(
      () => buildAdjacencyLookup(normalizedGraph),
      [normalizedGraph]
    );

    const focusNeighborhood = useMemo(() => {
      if (focusDepth === null || selectedNodeId === null) return null;
      return computeNeighborhood(
        normalizedGraph.nodes,
        normalizedGraph.edges,
        selectedNodeId,
        focusDepth
      );
    }, [normalizedGraph, selectedNodeId, focusDepth]);

    const activeNeighbors = useMemo(() => {
      if (selectedNodeId === null && hoveredNodeId === null) return null;
      const combined = new Set<string>();

      if (selectedNodeId !== null) {
        const selectedSet = adjacencyLookup.get(selectedNodeId);
        if (selectedSet) {
          for (const id of selectedSet) combined.add(id);
        }
      }

      if (hoveredNodeId !== null) {
        const hoveredSet = adjacencyLookup.get(hoveredNodeId);
        if (hoveredSet) {
          for (const id of hoveredSet) combined.add(id);
        }
      }

      return combined;
    }, [adjacencyLookup, selectedNodeId, hoveredNodeId]);

    const visualState = useMemo<GraphVisualState>(
      () => ({
        hiddenCategories,
        selectedNodeId,
        hoveredNodeId,
        activeNeighbors,
        focusNodeIds: focusNeighborhood ? focusNeighborhood.nodeIds : null,
        focusEdgeIds: focusNeighborhood ? focusNeighborhood.edgeIds : null,
        lensOverlay: lensOverlay ?? null,
      }),
      [
        hiddenCategories,
        selectedNodeId,
        hoveredNodeId,
        activeNeighbors,
        focusNeighborhood,
        lensOverlay,
      ]
    );

    const visualStateRef = useRef<GraphVisualState>(visualState);
    visualStateRef.current = visualState;

    // Clear stale hover if project changes or hovered node disappears after live refresh
    useEffect(() => {
      setHoveredNodeId((current) =>
        current && adjacencyLookup.has(current) ? current : null
      );
    }, [adjacencyLookup]);

    // Mount Sigma v4 WebGL instance once and kill cleanly on unmount
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const initialGraph = buildGraphologyGraph(normalizedGraph, layoutMode);
      let renderer: SigmaInstance;

      try {
        renderer = new Sigma<SigmaNodeAttributes, SigmaEdgeAttributes>(
          initialGraph,
          container,
          {
            primitives: createDarkSigmaPrimitives(() => dashOffsetRef.current),
            styles: DARK_SIGMA_STYLES,
            settings: DARK_SIGMA_SETTINGS,
            nodeReducer: (key, _data, attrs) =>
              reduceNodeAttributes(key, attrs, visualStateRef.current),
            edgeReducer: (key, _data, attrs, _edgeState, _graphState, graph) => {
              const source = graph.source(key);
              const target = graph.target(key);
              const sourceCategory = graph.getNodeAttribute(source, 'category');
              const targetCategory = graph.getNodeAttribute(target, 'category');
              return reduceEdgeAttributes(
                key,
                attrs,
                source,
                target,
                sourceCategory,
                targetCategory,
                visualStateRef.current
              );
            },
          }
        );
      } catch (err) {
        setWebglError(
          err instanceof Error ? err.message : 'Unable to initialize WebGL2 graph renderer'
        );
        return;
      }

      setWebglError(null);
      sigmaRef.current = renderer;
      mountedSignatureRef.current = {
        graph: normalizedGraph,
        layoutMode,
        projectId: normalizedGraph.projectInfo.id,
      };

      renderer.on('clickNode', ({ node }) => {
        onSelectNodeRef.current(node);
      });

      renderer.on('doubleClickNode', (payload) => {
        payload.preventSigmaDefault();
        onToggleFocusNodeRef.current(payload.node);
      });

      renderer.on('enterNode', ({ node }) => {
        setHoveredNodeId(node);
      });

      renderer.on('leaveNode', ({ node }) => {
        setHoveredNodeId((prev) => (prev === node ? null : prev));
      });

      renderer.on('clickStage', () => {
        onSelectNodeRef.current(null);
      });

      return () => {
        renderer.kill();
        if (sigmaRef.current === renderer) {
          sigmaRef.current = null;
        }
        mountedSignatureRef.current = null;
        hasInitialVisualSyncRef.current = false;
      };
      // Mount once on container initialization; graph/layout/visual updates flow below
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Swap Graphology instance when normalized graph or layout mode changes
    useEffect(() => {
      const renderer = sigmaRef.current;
      const mounted = mountedSignatureRef.current;
      if (!renderer || !mounted) return;

      if (mounted.graph === normalizedGraph && mounted.layoutMode === layoutMode) {
        return;
      }

      const nextGraph = buildGraphologyGraph(normalizedGraph, layoutMode);
      const projectChanged = mounted.projectId !== normalizedGraph.projectInfo.id;
      const layoutChanged = mounted.layoutMode !== layoutMode;
      const prevCamera =
        !projectChanged && !layoutChanged ? renderer.getCamera().getState() : null;

      mountedSignatureRef.current = {
        graph: normalizedGraph,
        layoutMode,
        projectId: normalizedGraph.projectInfo.id,
      };

      renderer.setGraph(nextGraph);
      if (projectChanged) {
        renderer.getCamera().setState({ x: 0.5, y: 0.5, ratio: 1, angle: 0 });
      } else if (layoutChanged) {
        void renderer
          .getCamera()
          .animate({ x: 0.5, y: 0.5, ratio: 1, angle: 0 }, { duration: 220 });
      } else if (prevCamera) {
        renderer.getCamera().setState(prevCamera);
      }
    }, [normalizedGraph, layoutMode]);

    // Refresh Sigma display buffers when reducers/filters/hover/selection change;
    // skip initial mount because new Sigma() evaluates reducers synchronously.
    useEffect(() => {
      const renderer = sigmaRef.current;
      if (!renderer) return;
      if (!hasInitialVisualSyncRef.current) {
        hasInitialVisualSyncRef.current = true;
        return;
      }
      renderer.scheduleRefresh();
    }, [visualState]);

    // Animate marching dashes along edges tracing into/out of the selected node.
    // Only schedules cheap WebGL redraws (no reducer or buffer rebuilds).
    useEffect(() => {
      if (selectedNodeId === null) {
        dashOffsetRef.current = 0;
        return;
      }

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReducedMotion) {
        dashOffsetRef.current = 0;
        return;
      }

      let rafId = 0;
      let lastTime = performance.now();

      const step = (now: number) => {
        const dtSeconds = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
        lastTime = now;
        dashOffsetRef.current =
          (dashOffsetRef.current + dtSeconds * SELECTED_EDGE_DASH_SPEED_PX_PER_SEC) %
          SELECTED_EDGE_DASH_CYCLE;
        sigmaRef.current?.scheduleRender();
        rafId = requestAnimationFrame(step);
      };

      rafId = requestAnimationFrame(step);
      return () => {
        cancelAnimationFrame(rafId);
      };
    }, [selectedNodeId]);

    useImperativeHandle(
      ref,
      () => ({
        zoomIn: () => {
          void sigmaRef.current?.getCamera().zoomIn({ duration: 200, factor: 1.45 });
        },
        zoomOut: () => {
          void sigmaRef.current?.getCamera().zoomOut({ duration: 200, factor: 1.45 });
        },
        fitView: () => {
          void sigmaRef.current?.getCamera().reset({ duration: 240 });
        },
        focusNode: (nodeId: string) => {
          const renderer = sigmaRef.current;
          if (!renderer) return;
          // Project canonical graph coords into [0, 1] camera space so pending
          // scheduleRefresh() cannot expose un-normalized nodeDataCache values.
          const target = resolveCameraNodeTarget(
            renderer.getGraph(),
            (coords) => renderer.graphToFramedGraph(coords),
            nodeId
          );
          if (!target) return;
          void renderer.getCamera().animate(
            { x: target.x, y: target.y, ratio: 0.35 },
            { duration: 280 }
          );
        },
      }),
      []
    );

    return (
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          backgroundColor: 'var(--bg-canvas)',
        }}
      >
        <div
          ref={containerRef}
          className="ag-graph-stage-grid"
          style={{ position: 'absolute', inset: 0 }}
          aria-label="Interactive circular architecture graph"
        />

        {webglError ? (
          <div
            role="alert"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              padding: '24px',
              backgroundColor: 'var(--bg-canvas)',
            }}
          >
            <div
              style={{
                maxWidth: '420px',
                padding: '18px 20px',
                backgroundColor: 'var(--bg-panel)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '10px',
                color: 'var(--text-secondary)',
                fontSize: '13px',
                lineHeight: 1.5,
              }}
            >
              <strong style={{ display: 'block', color: 'var(--text-primary)', marginBottom: '6px' }}>
                WebGL2 Canvas Unavailable
              </strong>
              {webglError}
            </div>
          </div>
        ) : normalizedGraph.nodes.length === 0 ? (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                padding: '12px 16px',
                backgroundColor: 'var(--bg-panel)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '8px',
                fontSize: '12.5px',
                color: 'var(--text-secondary)',
              }}
            >
              No circular nodes found in this project registry.
            </div>
          </div>
        ) : null}
      </div>
    );
  }
);
