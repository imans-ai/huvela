/**
 * The pure rules of `GraphCanvas`: the layered layout (derived positions, solid edges only), the
 * branches a collapse hides, the path to the root, the semantic zoom level and the keyboard
 * neighbours.
 */
import { describe, expect, it } from 'vitest';
import { collapseBranches, descendantsOf, fitAnchor, layoutGraph, pathEdges, pathToRoot, zoomLevel } from '../../app/kernel/visual/graph-layout';
import { indexGraph, neighbour } from '../../app/kernel/visual/graph-keys';
import type { GraphEdge } from '../../app/kernel/visual/graph-types';

const nodes = ['root', 'a', 'b', 'a1', 'a2', 'c'].map(id => ({ id }));
const solid = (source: string, target: string): GraphEdge => ({ id: `${source}>${target}`, source, target, style: 'solid' });
const edges: GraphEdge[] = [solid('root', 'a'), solid('root', 'b'), solid('a', 'a1'), solid('a', 'a2')];

describe('layoutGraph', () => {
  it('puts each level below its parent and keeps siblings apart', () => {
    const boxes = layoutGraph(nodes, edges, { direction: 'TB', nodeWidth: 200, nodeHeight: 80, nodeGap: 20, levelGap: 40 });
    const at = (id: string) => boxes.get(id)!;
    expect(at('a').y).toBe(at('root').y + 80 + 40);
    expect(at('a1').y).toBe(at('a').y + 80 + 40);
    expect(at('b').y).toBe(at('a').y);
    expect(Math.abs(at('a').x - at('b').x)).toBeGreaterThanOrEqual(200 + 20);
    expect(at('root')).toMatchObject({ width: 200, height: 80 });
  });

  it('lays out left to right when asked', () => {
    const boxes = layoutGraph(nodes, edges, { direction: 'LR', nodeWidth: 200, nodeHeight: 80, nodeGap: 20, levelGap: 40 });
    expect(boxes.get('a')!.x).toBeGreaterThan(boxes.get('root')!.x);
    expect(boxes.get('a')!.y).not.toBe(boxes.get('b')!.y);
  });

  it('is derived: the same input gives the same boxes, whatever the order of the edges', () => {
    const first = layoutGraph(nodes, edges);
    const second = layoutGraph(nodes, [...edges].reverse());
    expect([...second.keys()].sort()).toEqual([...first.keys()].sort());
    expect(second.get('a1')!.y).toBe(first.get('a1')!.y);
  });

  it('lets a dashed edge draw but never move a node, and ignores edges to unknown nodes', () => {
    const plain = layoutGraph(nodes, edges);
    const dashed: GraphEdge[] = [...edges, { id: 'd', source: 'b', target: 'a1', style: 'dashed' }, solid('root', 'ghost')];
    const withDashed = layoutGraph(nodes, dashed);
    for (const { id } of nodes) expect(withDashed.get(id)).toEqual(plain.get(id));
    expect(withDashed.has('ghost')).toBe(false);
  });

  it('places a graph with several roots side by side', () => {
    const boxes = layoutGraph(nodes, edges);
    expect(boxes.get('c')!.y).toBe(boxes.get('root')!.y);
    expect(boxes.get('c')!.x).not.toBe(boxes.get('root')!.x);
  });
});

describe('the anchor of a fit held at its zoom floor', () => {
  it('is the selected node when drawn, else the first root', () => {
    expect(fitAnchor(nodes, edges, 'a1')).toBe('a1');
    expect(fitAnchor(nodes, edges, null)).toBe('root');
    expect(fitAnchor(nodes.filter(node => node.id !== 'a1'), edges, 'a1')).toBe('root');
    expect(fitAnchor([], [], null)).toBeNull();
  });
});

describe('collapsed branches', () => {
  it('finds every node under a node through solid edges', () => {
    expect([...descendantsOf(edges, 'root')].sort()).toEqual(['a', 'a1', 'a2', 'b']);
    expect([...descendantsOf(edges, 'a1')]).toEqual([]);
    expect([...descendantsOf([...edges, solid('a1', 'root')], 'root')].sort()).toEqual(['a', 'a1', 'a2', 'b']);
  });

  it('hides the branch and counts it for the "+n" badge', () => {
    const view = collapseBranches(nodes, edges, ['a']);
    expect(view.nodes.map(node => node.id)).toEqual(['root', 'a', 'b', 'c']);
    expect(view.edges.map(edge => edge.id)).toEqual(['root>a', 'root>b']);
    expect(view.hiddenBy.get('a')).toBe(2);
  });

  it('counts a collapsed branch inside another collapsed branch for the outer one only', () => {
    const view = collapseBranches(nodes, edges, ['a', 'root']);
    expect(view.nodes.map(node => node.id)).toEqual(['root', 'c']);
    expect(view.hiddenBy.get('root')).toBe(4);
    expect(view.hiddenBy.has('a')).toBe(false);
  });

  it('ignores a collapsed id that is not drawn', () => {
    expect(collapseBranches(nodes, edges, ['nobody']).nodes).toHaveLength(nodes.length);
  });
});

describe('the path to the root', () => {
  it('lists the node and its ancestors, nearest first, and the edges that join them', () => {
    expect(pathToRoot(edges, 'a2')).toEqual(['a2', 'a', 'root']);
    expect(pathToRoot(edges, 'root')).toEqual(['root']);
    expect([...pathEdges(edges, pathToRoot(edges, 'a2'))].sort()).toEqual(['a>a2', 'root>a']);
  });

  it('stops on a cycle', () => {
    expect(pathToRoot([solid('x', 'y'), solid('y', 'x')], 'x')).toEqual(['x', 'y']);
  });
});

describe('semantic zoom', () => {
  it('is far below half size, near from nine tenths', () => {
    expect([0.2, 0.49, 0.5, 0.89, 0.9, 1.5].map(zoomLevel)).toEqual(['far', 'far', 'mid', 'mid', 'near', 'near']);
  });
});

describe('keyboard neighbours', () => {
  const top = indexGraph(nodes, [...edges, { id: 'd', source: 'b', target: 'a1', style: 'dashed' }], 'TB');

  it('moves up to the parent, down to the first child and sideways to siblings', () => {
    expect(neighbour(top, 'a1', 'ArrowUp')).toBe('a');
    expect(neighbour(top, 'a', 'ArrowDown')).toBe('a1');
    expect(neighbour(top, 'a', 'ArrowRight')).toBe('b');
    expect(neighbour(top, 'b', 'ArrowLeft')).toBe('a');
    expect(neighbour(top, 'a2', 'ArrowLeft')).toBe('a1');
  });

  it('stays put at the ends', () => {
    expect(neighbour(top, 'root', 'ArrowUp')).toBeNull();
    expect(neighbour(top, 'b', 'ArrowDown')).toBeNull();
    expect(neighbour(top, 'a', 'ArrowLeft')).toBeNull();
    expect(neighbour(top, 'b', 'ArrowRight')).toBeNull();
  });

  it('treats the roots as siblings and Home as the first root', () => {
    expect(neighbour(top, 'root', 'ArrowRight')).toBe('c');
    expect(neighbour(top, 'c', 'ArrowLeft')).toBe('root');
    expect(neighbour(top, 'a2', 'Home')).toBe('root');
  });

  it('never follows a dashed edge', () => {
    expect(neighbour(top, 'b', 'ArrowDown')).toBeNull();
    expect(neighbour(top, 'a1', 'ArrowUp')).toBe('a');
  });

  it('swaps the pairs of keys when the chart runs left to right', () => {
    const across = indexGraph(nodes, edges, 'LR');
    expect(neighbour(across, 'a', 'ArrowLeft')).toBe('root');
    expect(neighbour(across, 'a', 'ArrowRight')).toBe('a1');
    expect(neighbour(across, 'a', 'ArrowDown')).toBe('b');
    expect(neighbour(across, 'b', 'ArrowUp')).toBe('a');
  });

  it('answers null for a node it does not know', () => {
    expect(neighbour(top, 'nobody', 'ArrowDown')).toBeNull();
  });
});
