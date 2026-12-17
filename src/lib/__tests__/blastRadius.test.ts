import { describe, expect, it } from 'vitest';
import { buildBlastRadiusOverlay, computeBlastRadius } from '../blastRadius';
import type { EdgeKind, GraphEdge, GraphNode, NodeCategory } from '../../types/registry';

function makeNode(id: string, category: NodeCategory): GraphNode {
  return {
    id,
    label: id,
    category,
    fileLocation: category === 'external' ? null : `src/${category}/${id}.ts`,
    relevantFiles: category === 'external' ? [] : [`src/${category}/${id}.ts`],
    fileStatus: category === 'external' ? 'virtual' : 'valid',
    inDegree: 0,
    outDegree: 0,
    radius: 8,
    hasAiDescription: true,
    raw:
      category === 'external'
        ? { id, name: id.replace(/^ext:/, ''), packageName: id.replace(/^ext:/, ''), external: true }
        : { id, name: id, file_location: `src/${category}/${id}.ts`, file_status: 'valid' },
  };
}

function makeEdge(source: string, target: string, kind: EdgeKind = 'depends_on'): GraphEdge {
  const id =
    kind === 'related_stylesheet'
      ? `${source < target ? source : target}<->${source < target ? target : source}:${kind}`
      : `${source}->${target}:${kind}`;
  return { id, source, target, kind };
}

describe('blastRadius', () => {
  it('traverses linear and diamond chains accurately in reverse, forward, and both directions', () => {
    // HomePage -> Navbar -> useAuth -> ext:jose
    // HomePage -> AuthBanner -> useAuth
    const nodes: GraphNode[] = [
      makeNode('HomePage', 'pages'),
      makeNode('Navbar', 'components'),
      makeNode('AuthBanner', 'components'),
      makeNode('useAuth', 'functionalities'),
      makeNode('ext:jose', 'external'),
      makeNode('UnrelatedAsset', 'assets'),
    ];
    const edges: GraphEdge[] = [
      makeEdge('HomePage', 'Navbar', 'uses_component'),
      makeEdge('HomePage', 'AuthBanner', 'uses_component'),
      makeEdge('Navbar', 'useAuth', 'uses_functionality'),
      makeEdge('AuthBanner', 'useAuth', 'uses_functionality'),
      makeEdge('useAuth', 'ext:jose', 'external_dep'),
    ];

    const reverse = computeBlastRadius(nodes, edges, 'useAuth', {
      direction: 'reverse',
      maxHops: 'all',
    });
    expect(reverse).not.toBeNull();
    expect(reverse?.directNodeIds).toEqual(['AuthBanner', 'Navbar']);
    expect(reverse?.transitiveNodeIds).toEqual(['HomePage']);
    expect(reverse?.hopByNode.get('useAuth')).toBe(0);
    expect(reverse?.hopByNode.get('HomePage')).toBe(2);
    expect(reverse?.hopByNode.has('ext:jose')).toBe(false);
    expect(reverse?.totalImpacted).toBe(3);
    expect(reverse?.byCategory).toEqual({
      pages: 1,
      components: 2,
      functionalities: 0,
      stylesheets: 0,
      assets: 0,
      external: 0,
    });
    expect(reverse?.impactedEdgeIds).toEqual(
      new Set([
        'Navbar->useAuth:uses_functionality',
        'AuthBanner->useAuth:uses_functionality',
        'HomePage->Navbar:uses_component',
        'HomePage->AuthBanner:uses_component',
      ])
    );

    const forward = computeBlastRadius(nodes, edges, 'Navbar', {
      direction: 'forward',
      maxHops: 'all',
    });
    expect(forward?.directNodeIds).toEqual(['useAuth']);
    expect(forward?.transitiveNodeIds).toEqual(['ext:jose']);
    expect(forward?.hopByNode.has('HomePage')).toBe(false);

    const both = computeBlastRadius(nodes, edges, 'Navbar', {
      direction: 'both',
      maxHops: 'all',
    });
    expect(both?.directNodeIds).toEqual(['HomePage', 'useAuth']);
    expect(both?.transitiveNodeIds).toEqual(['AuthBanner', 'ext:jose']);
  });

  it('respects maxHops bounds and computes exact impactRatio', () => {
    const nodes = [
      makeNode('P1', 'pages'),
      makeNode('C1', 'components'),
      makeNode('C2', 'components'),
      makeNode('F1', 'functionalities'),
    ];
    const edges = [
      makeEdge('P1', 'C1', 'uses_component'),
      makeEdge('C1', 'C2', 'child_component'),
      makeEdge('C2', 'F1', 'uses_functionality'),
    ];

    const hop1 = computeBlastRadius(nodes, edges, 'F1', { direction: 'reverse', maxHops: 1 });
    expect(hop1?.directNodeIds).toEqual(['C2']);
    expect(hop1?.transitiveNodeIds).toEqual([]);
    expect(hop1?.totalImpacted).toBe(1);
    expect(hop1?.impactRatio).toBeCloseTo(1 / 3);

    const hop2 = computeBlastRadius(nodes, edges, 'F1', { direction: 'reverse', maxHops: 2 });
    expect(hop2?.directNodeIds).toEqual(['C2']);
    expect(hop2?.transitiveNodeIds).toEqual(['C1']);
    expect(hop2?.totalImpacted).toBe(2);
    expect(hop2?.impactRatio).toBeCloseTo(2 / 3);

    const allHops = computeBlastRadius(nodes, edges, 'F1', { direction: 'reverse', maxHops: 'all' });
    expect(allHops?.directNodeIds).toEqual(['C2']);
    expect(allHops?.transitiveNodeIds).toEqual(['C1', 'P1']);
    expect(allHops?.totalImpacted).toBe(3);
    expect(allHops?.impactRatio).toBe(1);
  });

  it('handles cycles and symmetric related_stylesheet links without infinite loops', () => {
    const nodes = [
      makeNode('tokens_css', 'stylesheets'),
      makeNode('workbench_css', 'stylesheets'),
      makeNode('Navbar', 'components'),
      makeNode('CycleA', 'functionalities'),
      makeNode('CycleB', 'functionalities'),
    ];
    const edges: GraphEdge[] = [
      {
        id: 'tokens_css<->workbench_css:related_stylesheet',
        source: 'tokens_css',
        target: 'workbench_css',
        kind: 'related_stylesheet',
      },
      makeEdge('Navbar', 'workbench_css', 'uses_stylesheet'),
      makeEdge('CycleA', 'CycleB', 'depends_on'),
      makeEdge('CycleB', 'CycleA', 'depends_on'),
    ];

    const fromWorkbenchReverse = computeBlastRadius(nodes, edges, 'workbench_css', {
      direction: 'reverse',
      maxHops: 'all',
    });
    expect(fromWorkbenchReverse?.directNodeIds).toEqual(['Navbar', 'tokens_css']);
    expect(fromWorkbenchReverse?.impactedEdgeIds.has('tokens_css<->workbench_css:related_stylesheet')).toBe(
      true
    );

    const fromTokensForward = computeBlastRadius(nodes, edges, 'tokens_css', {
      direction: 'forward',
      maxHops: 'all',
    });
    expect(fromTokensForward?.directNodeIds).toEqual(['workbench_css']);

    const cyclic = computeBlastRadius(nodes, edges, 'CycleA', {
      direction: 'both',
      maxHops: 'all',
    });
    expect(cyclic?.directNodeIds).toEqual(['CycleB']);
    expect(cyclic?.transitiveNodeIds).toEqual([]);
    expect(cyclic?.totalImpacted).toBe(1);
  });

  it('handles negative cases and builds non-mutating overlays with exact hex tokens', () => {
    expect(computeBlastRadius([], [], 'missing', { direction: 'reverse', maxHops: 'all' })).toBeNull();
    expect(
      computeBlastRadius([makeNode('Home', 'pages')], [], '', {
        direction: 'reverse',
        maxHops: 1,
      })
    ).toBeNull();
    expect(
      computeBlastRadius([makeNode('Home', 'pages')], [], 'Nope', {
        direction: 'reverse',
        maxHops: 1,
      })
    ).toBeNull();
    expect(buildBlastRadiusOverlay(null)).toBeNull();

    const nodes = [
      makeNode('Home', 'pages'),
      makeNode('Card', 'components'),
      makeNode('useTheme', 'functionalities'),
      makeNode('Idle', 'assets'),
    ];
    const edges = [
      { id: 'e-home-card', source: 'Home', target: 'Card', kind: 'uses_component' as const },
      { id: 'e-card-theme', source: 'Card', target: 'useTheme', kind: 'uses_functionality' as const },
    ];
    const snapshot = structuredClone(nodes);

    const result = computeBlastRadius(nodes, edges, 'useTheme', {
      direction: 'reverse',
      maxHops: 'all',
    });
    const overlay = buildBlastRadiusOverlay(result);

    expect(nodes).toEqual(snapshot);
    expect(overlay).not.toBeNull();
    expect(overlay?.dimUnmatched).toBe(true);
    expect(overlay?.nodeColorOverrides?.get('useTheme')).toBe('#8b5cf6');
    expect(overlay?.nodeColorOverrides?.get('Card')).toBe('#f59e0b');
    expect(overlay?.nodeColorOverrides?.get('Home')).toBe('#b45309');
    expect(overlay?.highlightedNodeIds).toEqual(new Set(['useTheme', 'Card', 'Home']));
    expect(overlay?.edgeColorOverrides?.get('e-card-theme')).toBe('#8b5cf6');
    expect(overlay?.edgeColorOverrides?.get('e-home-card')).toBe('#5b4699');
  });
});
