/**
 * The pure part of the org chart screens: how the chart's windows become the nodes and edges of
 * `GraphCanvas` (units, or people with their dotted lines), how lazily loaded windows merge, the
 * ticks of the "as of" control, and the focus card a phone shows. No Nuxt or Vue runtime import;
 * tested in `test/client/people-directory-chart.test.ts`.
 */
import type { AsOfTick, GraphEdge, GraphNode } from '../../../kernel/visual';
import type { UnitPerson, UnitSummary } from '../../org';
import { type ChartEdge, type ChartSlot, type ChartUnit, type ReportNode, type TreeChange, headcountOf } from './types';

export interface ChartGraph<D> {
  readonly nodes: readonly GraphNode<D>[];
  readonly edges: readonly GraphEdge[];
}

const unique = <T extends { readonly id: string }>(items: readonly T[]): T[] => {
  const byId = new Map<string, T>();
  for (const item of items) byId.set(item.id, item);
  return [...byId.values()];
};

/**
 * The units loaded so far as a graph. A unit whose sub-units are not all loaded carries `more`, the
 * count the "+n" badge asks for. A later window replaces an earlier one for the same unit.
 */
export function unitGraph(units: readonly ChartUnit[]): ChartGraph<ChartUnit> {
  const all = unique(units);
  const present = new Set(all.map(unit => unit.id));
  const loadedChildren = new Map<string, number>();
  for (const unit of all) if (unit.parentId !== null && present.has(unit.parentId)) loadedChildren.set(unit.parentId, (loadedChildren.get(unit.parentId) ?? 0) + 1);
  return {
    nodes: all.map(unit => ({
      id: unit.id,
      data: unit,
      label: unit.name,
      more: Math.max(0, unit.childCount - (loadedChildren.get(unit.id) ?? 0)),
    })),
    edges: all.filter(unit => unit.parentId !== null && present.has(unit.parentId)).map(unit => ({
      id: `${unit.parentId}>${unit.id}`,
      source: unit.parentId!,
      target: unit.id,
      style: 'solid' as const,
    })),
  };
}

/** Merges windows of the people view by node id; a later window wins (its `childCount` is fresher). */
export function mergeReports(...windows: readonly (readonly ReportNode[])[]): ReportNode[] {
  return unique(windows.flat());
}

/**
 * The people view as a graph: solid edges are reporting lines, dashed edges are dotted-line
 * managers (drawn from the manager to the person, between nodes both drawn). A restricted person is
 * a placeholder node.
 */
export function reportsGraph(nodes: readonly ReportNode[], dotted: readonly ChartEdge[] | null, restrictedLabel: string): ChartGraph<ReportNode> {
  const all = unique(nodes);
  const present = new Set(all.map(node => node.id));
  const loadedChildren = new Map<string, number>();
  for (const node of all) if (node.parentId !== null && present.has(node.parentId)) loadedChildren.set(node.parentId, (loadedChildren.get(node.parentId) ?? 0) + 1);
  const edges: GraphEdge[] = all.filter(node => node.parentId !== null && present.has(node.parentId)).map(node => ({
    id: `${node.parentId}>${node.id}`,
    source: node.parentId!,
    target: node.id,
    style: 'solid' as const,
  }));
  for (const edge of dotted ?? []) {
    if (present.has(edge.from.relationshipId) && present.has(edge.to.relationshipId)) {
      edges.push({ id: `dotted:${edge.to.relationshipId}>${edge.from.relationshipId}`, source: edge.to.relationshipId, target: edge.from.relationshipId, style: 'dashed' });
    }
  }
  return {
    nodes: all.map(node => ({
      id: node.id,
      data: node,
      label: node.slot.kind === 'person' ? node.slot.name : restrictedLabel,
      placeholder: node.slot.kind === 'restricted',
      more: Math.max(0, node.childCount - (loadedChildren.get(node.id) ?? 0)),
    })),
    edges,
  };
}

/** The ticks of an "as of" control: one per date the structure changes on, labelled with what happens. */
export function changeTicks(changes: readonly TreeChange[], describe: (change: TreeChange) => string): AsOfTick[] {
  return changes.map(change => ({ date: change.on, label: describe(change) }));
}

export interface FocusCard<D> {
  readonly parent: GraphNode<D> | null;
  readonly node: GraphNode<D> | null;
  readonly children: readonly GraphNode<D>[];
}

/**
 * What a phone shows for a focused node: its parent above and its children below. With nothing
 * selected, or a selection that is not in the graph, the first node without a parent is the focus.
 */
export function focusCard<D>(graph: ChartGraph<D>, selected: string | null): FocusCard<D> {
  const byId = new Map(graph.nodes.map(node => [node.id, node]));
  const parentOf = new Map<string, string>();
  for (const edge of graph.edges) if (edge.style === 'solid' && !parentOf.has(edge.target)) parentOf.set(edge.target, edge.source);
  const id = selected !== null && byId.has(selected) ? selected : graph.nodes.find(node => !parentOf.has(node.id))?.id ?? null;
  if (id === null) return { parent: null, node: null, children: [] };
  const parentId = parentOf.get(id);
  return {
    parent: parentId === undefined ? null : byId.get(parentId) ?? null,
    node: byId.get(id) ?? null,
    children: graph.edges.filter(edge => edge.style === 'solid' && edge.source === id).flatMap(edge => byId.get(edge.target) ?? []),
  };
}

const personOf = (slot: ChartSlot | null): UnitPerson | null => {
  if (slot === null) return null;
  return { kind: slot.kind, name: slot.kind === 'person' ? slot.name : '' };
};

/**
 * What the units chart of `org` says about a unit's people, from the directory's chart window: the
 * head (a restricted one stays a placeholder), whether the headship is vacant, who acts for it and
 * how many people the unit shows. No open positions: nothing here carries them yet.
 */
export function unitSummaryOf(unit: ChartUnit): UnitSummary {
  return { head: personOf(unit.head), vacant: unit.vacant, acting: personOf(unit.acting), headcount: headcountOf(unit) };
}
