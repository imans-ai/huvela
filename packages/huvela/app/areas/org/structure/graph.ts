/**
 * The pure part of the units canvas: the unit tree as the nodes and edges of `GraphCanvas`, the
 * ticks of the "as of" control, and what is refused before a dragged unit opens the move form (the
 * server still refuses a cycle; this only spares the user the form). No Nuxt or Vue runtime import;
 * tested in `test/client/org-structure.test.ts`.
 */
import type { AsOfTick, GraphEdge, GraphNode } from '../../../kernel/visual';
import { type TreeChange, type UnitNode, ancestorsOf, subtreeOf } from './model';

/** The head, headcount and open positions of each unit, from whichever area knows them (`registerUnitSummary`). */
export interface UnitPerson {
  readonly kind: 'person' | 'restricted';
  readonly name: string;
}

export interface UnitSummary {
  /** The substantive head; `null` when the headship is vacant. */
  readonly head: UnitPerson | null;
  readonly vacant: boolean;
  /** Who acts for a vacant or absent head. */
  readonly acting: UnitPerson | null;
  readonly headcount: number;
  /** Only when the data carries it. */
  readonly openPositions?: number;
}

/** A unit node's data: the unit and what is known about its people. */
export interface UnitNodeData {
  readonly unit: UnitNode;
  /** `undefined`: nobody told (the viewer may not read it, or the unit is outside their cover). */
  readonly summary: UnitSummary | undefined;
}

export function unitsGraph(
  units: readonly UnitNode[],
  summaries: Readonly<Record<string, UnitSummary>> | undefined,
): { nodes: GraphNode<UnitNodeData>[]; edges: GraphEdge[] } {
  const present = new Set(units.map(unit => unit.id));
  return {
    nodes: units.map(unit => ({ id: unit.id, label: unit.name, data: { unit, summary: summaries?.[unit.id] } })),
    edges: units.filter(unit => unit.parentId !== null && present.has(unit.parentId)).map(unit => ({
      id: `${unit.parentId}>${unit.id}`,
      source: unit.parentId!,
      target: unit.id,
      style: 'solid' as const,
    })),
  };
}

/**
 * The branches the chart opens with folded, so that the first fit shows names that can be read
 * (QA round 3): the top unit and its sub-units are drawn, each sub-unit with sub-units of its own
 * shows "+n" instead. The units above the selected one stay open, so the selection is drawn.
 */
export function initiallyFolded(units: readonly UnitNode[], selected: string | null): string[] {
  const top = Math.min(...units.map(unit => unit.depth));
  const open = new Set(selected === null ? [] : ancestorsOf(units, selected));
  return units.filter(unit => unit.depth > top && unit.childCount > 0 && !open.has(unit.id)).map(unit => unit.id);
}

/** One tick per date the tree changes on, labelled with what the page says about it. */
export function changeTicks(changes: readonly TreeChange[], describe: (change: TreeChange) => string): AsOfTick[] {
  return changes.map(change => ({ date: change.on, label: describe(change) }));
}

export type MoveRefusal = 'itself' | 'inside' | 'same_parent';

/**
 * Why a unit dropped on another cannot open the move form: it is the unit itself, one of its own
 * sub-units (a cycle), or already where it was dropped. `null` when the form may open.
 */
export function moveRefusal(units: readonly UnitNode[], unitId: string, targetId: string): MoveRefusal | null {
  if (unitId === targetId) return 'itself';
  if (subtreeOf(units, unitId).includes(targetId)) return 'inside';
  if (units.find(unit => unit.id === unitId)?.parentId === targetId) return 'same_parent';
  return null;
}

/** The date a move form opens with: the date being read, but never in the past. */
export function moveDate(readOn: string, today: string): string {
  return readOn >= today ? readOn : today;
}
