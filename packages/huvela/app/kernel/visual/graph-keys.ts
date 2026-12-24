/**
 * The keyboard path of `GraphCanvas`: which node an arrow key moves to. The path follows the
 * parent-to-child (solid) edges only. No Vue or Nuxt runtime import; tested in
 * `test/client/visual-graph.test.ts`.
 */
import type { GraphDirection, GraphEdge, GraphNode } from './graph-types';

export interface GraphIndex {
  readonly direction: GraphDirection;
  /** Node ids in the order the page gave them. */
  readonly order: readonly string[];
  readonly parents: ReadonlyMap<string, string>;
  readonly children: ReadonlyMap<string, readonly string[]>;
}

/** Indexes the nodes and the solid edges for keyboard moves. */
export function indexGraph(nodes: readonly Pick<GraphNode, 'id'>[], edges: readonly GraphEdge[], direction: GraphDirection = 'TB'): GraphIndex {
  const known = new Set(nodes.map(node => node.id));
  const parents = new Map<string, string>();
  const children = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.style !== 'solid' || !known.has(edge.source) || !known.has(edge.target) || parents.has(edge.target) || edge.source === edge.target) continue;
    parents.set(edge.target, edge.source);
    children.set(edge.source, [...(children.get(edge.source) ?? []), edge.target]);
  }
  return { direction, order: nodes.map(node => node.id), parents, children };
}

export type MoveKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home';

const siblingsOf = (graph: GraphIndex, id: string): readonly string[] => {
  const parent = graph.parents.get(id);
  return parent === undefined ? graph.order.filter(item => !graph.parents.has(item)) : graph.children.get(parent) ?? [];
};

/**
 * The node a key moves to from `id`, or `null` when there is none (the focus stays). Top to bottom:
 * Up is the parent, Down the first child, Left and Right the previous and next sibling. Left to
 * right swaps the pairs: Left is the parent, Right the first child, Up and Down the siblings.
 * Siblings of a root are the other roots. Home goes to the first root.
 */
export function neighbour(graph: GraphIndex, id: string, key: MoveKey): string | null {
  if (!graph.order.includes(id)) return key === 'Home' ? graph.order.find(item => !graph.parents.has(item)) ?? null : null;
  if (key === 'Home') return graph.order.find(item => !graph.parents.has(item)) ?? null;
  const vertical = graph.direction === 'TB';
  const towardsParent = vertical ? 'ArrowUp' : 'ArrowLeft';
  const towardsChild = vertical ? 'ArrowDown' : 'ArrowRight';
  if (key === towardsParent) return graph.parents.get(id) ?? null;
  if (key === towardsChild) return graph.children.get(id)?.[0] ?? null;
  const siblings = siblingsOf(graph, id);
  const index = siblings.indexOf(id);
  const previous = key === (vertical ? 'ArrowLeft' : 'ArrowUp');
  return siblings[previous ? index - 1 : index + 1] ?? null;
}
