/**
 * The pure part of `GraphCanvas` layout: a layered layout that dagre computes from the nodes and
 * the solid edges on every render (positions are derived and never stored), the nodes a collapsed
 * branch hides, the path from a node to the root, and the semantic zoom level. No Vue or Nuxt
 * runtime import; tested in `test/client/visual-graph.test.ts`.
 */
import dagre from '@dagrejs/dagre';
import type { Box, GraphDirection, GraphEdge, GraphNode, GraphZoom } from './graph-types';

export interface LayoutOptions {
  readonly direction?: GraphDirection;
  /** The size of every node card. */
  readonly nodeWidth?: number;
  readonly nodeHeight?: number;
  /** The gap between siblings and between levels. */
  readonly nodeGap?: number;
  readonly levelGap?: number;
}

export const DEFAULT_LAYOUT = {
  direction: 'TB',
  nodeWidth: 240,
  nodeHeight: 104,
  nodeGap: 24,
  levelGap: 56,
} as const satisfies Required<LayoutOptions>;

/**
 * Where each node goes: the top-left corner and the size of its box. Only solid edges shape the
 * layout; a dashed edge never moves a node. Edges naming an unknown node are ignored, and a graph
 * with several roots is laid out as a forest, side by side.
 */
export function layoutGraph(
  nodes: readonly Pick<GraphNode, 'id'>[],
  edges: readonly GraphEdge[],
  options: LayoutOptions = {},
): ReadonlyMap<string, Box> {
  const config = { ...DEFAULT_LAYOUT, ...options };
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({ rankdir: config.direction, nodesep: config.nodeGap, ranksep: config.levelGap, marginx: 0, marginy: 0 });
  graph.setDefaultEdgeLabel(() => ({}));
  const known = new Set(nodes.map(node => node.id));
  for (const node of nodes) graph.setNode(node.id, { width: config.nodeWidth, height: config.nodeHeight });
  for (const edge of edges) {
    if (edge.style === 'solid' && known.has(edge.source) && known.has(edge.target)) graph.setEdge(edge.source, edge.target);
  }
  dagre.layout(graph);
  const boxes = new Map<string, Box>();
  for (const node of nodes) {
    const placed = graph.node(node.id) as { x: number; y: number } | undefined;
    if (!placed) continue;
    boxes.set(node.id, {
      x: Math.round(placed.x - config.nodeWidth / 2),
      y: Math.round(placed.y - config.nodeHeight / 2),
      width: config.nodeWidth,
      height: config.nodeHeight,
    });
  }
  return boxes;
}

/** Every node under `id` through solid edges (not `id` itself). A cycle in the input ends the walk. */
export function descendantsOf(edges: readonly GraphEdge[], id: string): ReadonlySet<string> {
  const children = new Map<string, string[]>();
  for (const edge of edges) if (edge.style === 'solid') children.set(edge.source, [...(children.get(edge.source) ?? []), edge.target]);
  const found = new Set<string>();
  const queue = [...(children.get(id) ?? [])];
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (found.has(next) || next === id) continue;
    found.add(next);
    queue.push(...(children.get(next) ?? []));
  }
  return found;
}

export interface CollapsedView<N extends Pick<GraphNode, 'id'>> {
  readonly nodes: readonly N[];
  readonly edges: readonly GraphEdge[];
  /** For each collapsed node, how many nodes its branch hides ("+n"). */
  readonly hiddenBy: ReadonlyMap<string, number>;
}

/**
 * What a canvas draws when some branches are collapsed: the branch's nodes and the edges touching
 * them are left out, and each collapsed node reports how many nodes it hides. A collapsed node
 * inside another collapsed branch is hidden with it and counts for the outer one only.
 */
export function collapseBranches<N extends Pick<GraphNode, 'id'>>(
  nodes: readonly N[],
  edges: readonly GraphEdge[],
  collapsed: readonly string[],
): CollapsedView<N> {
  const present = new Set(nodes.map(node => node.id));
  const hidden = new Set<string>();
  const hiddenBy = new Map<string, number>();
  for (const id of collapsed) {
    if (!present.has(id)) continue;
    const below = [...descendantsOf(edges, id)].filter(item => present.has(item));
    hiddenBy.set(id, below.length);
    for (const item of below) hidden.add(item);
  }
  for (const id of hidden) hiddenBy.delete(id);
  return {
    nodes: nodes.filter(node => !hidden.has(node.id)),
    edges: edges.filter(edge => !hidden.has(edge.source) && !hidden.has(edge.target)),
    hiddenBy,
  };
}

/**
 * Where a fit held at its zoom floor centres: the selected node when it is drawn, else the first
 * drawn node no drawn edge points at (a root); `null` for an empty graph.
 */
export function fitAnchor(nodes: readonly Pick<GraphNode, 'id'>[], edges: readonly GraphEdge[], selected: string | null): string | null {
  if (selected !== null && nodes.some(node => node.id === selected)) return selected;
  const targets = new Set(edges.map(edge => edge.target));
  return nodes.find(node => !targets.has(node.id))?.id ?? null;
}

/** The node and its ancestors up to the root through solid edges, nearest first. */
export function pathToRoot(edges: readonly GraphEdge[], id: string): readonly string[] {
  const parent = new Map<string, string>();
  for (const edge of edges) if (edge.style === 'solid' && !parent.has(edge.target)) parent.set(edge.target, edge.source);
  const path = [id];
  const seen = new Set(path);
  let next = parent.get(id);
  while (next !== undefined && !seen.has(next)) {
    path.push(next);
    seen.add(next);
    next = parent.get(next);
  }
  return path;
}

/** The edges that join a path's nodes, for highlighting. */
export function pathEdges(edges: readonly GraphEdge[], path: readonly string[]): ReadonlySet<string> {
  const inPath = new Set(path);
  return new Set(edges.filter(edge => edge.style === 'solid' && inPath.has(edge.source) && inPath.has(edge.target)).map(edge => edge.id));
}

/** Zoom thresholds of the node slot: below `FAR` only a name fits, from `NEAR` every fact does. */
export const ZOOM_THRESHOLDS = { far: 0.5, near: 0.9 } as const;

export function zoomLevel(zoom: number): GraphZoom {
  if (zoom < ZOOM_THRESHOLDS.far) return 'far';
  if (zoom < ZOOM_THRESHOLDS.near) return 'mid';
  return 'near';
}
