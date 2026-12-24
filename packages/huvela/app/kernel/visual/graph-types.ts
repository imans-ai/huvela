/**
 * The shapes `GraphCanvas` and its pure helpers share. No Vue or Nuxt runtime import, so the layout
 * and the keyboard rules are tested in plain Vitest (`test/client/visual-graph.test.ts`).
 */

/** A node of the graph. `data` is the page's own and reaches the node slot untouched. */
export interface GraphNode<D = unknown> {
  readonly id: string;
  readonly data: D;
  /** The text a screen reader announces for the node. */
  readonly label?: string;
  /**
   * A ghost: the node keeps its place in the tree and the slot draws it with its text blanked
   * (something the viewer may not see is a state, never a gap).
   */
  readonly placeholder?: boolean;
  /** How many children exist but are not in `nodes` yet; the "+n" badge asks the page for them. */
  readonly more?: number;
}

export type GraphEdgeStyle = 'solid' | 'dashed';

/**
 * An edge. A solid edge is a parent-to-child link: it shapes the layered layout and the keyboard
 * path. A dashed edge is drawn but never moves a node and is never a keyboard path.
 */
export interface GraphEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly style: GraphEdgeStyle;
}

export type GraphDirection = 'TB' | 'LR';

/** How near the viewer is, for the node slot: a name only (far), a card (mid), every fact (near). */
export type GraphZoom = 'far' | 'mid' | 'near';

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
