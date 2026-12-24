/**
 * The rules of a Reorganization plan. Pure.
 *
 * - `chartAfter`: the org chart on the effective date as the plan would leave it, from the chart
 *   before and the unit operations (create, rename, move, close), each unit marked with what changed.
 * - `planIssues`: what refuses a plan when it is submitted or applied: operations on units that are
 *   not open, a parent that does not resolve, a cycle, a closing unit that keeps sub-units, people
 *   moved into a closing unit, heads appointed to a closing unit, and people left in a closing unit.
 * - `peopleLeft`: the relationships that would stay in a closing unit.
 * - `unitsOfPlan` and `conflictsWith`: the units a plan touches, and the other submitted plans that
 *   touch any of them (a unit may be in only one submitted plan at a time).
 * - `structureOf`: one side of the chart as nodes and parent-to-child edges, as the planner's
 *   canvas draws it.
 */
import type { Id } from '../../../../../kernel/ids';

/** A unit of the chart on one side. */
export interface ChartUnit {
  readonly id: Id;
  readonly parentId: Id | null;
  readonly name: string;
  readonly typeCode: string;
  readonly legalEntityId: Id | null;
}

/** What a plan does to a unit. `newId` of a creation is chosen when the plan is drafted, so people can be moved into it. */
export type PlanOperation
  = | { readonly op: 'create'; readonly ref: string; readonly newId: Id; readonly name: string; readonly typeCode: string; readonly parentId?: Id | null; readonly parentRef?: string; readonly defaultCostCentreId?: Id | null; readonly legalEntityId?: Id | null }
    | { readonly op: 'rename'; readonly unitId: Id; readonly name: string }
    | { readonly op: 'move'; readonly unitId: Id; readonly parentId?: Id | null; readonly parentRef?: string }
    | { readonly op: 'close'; readonly unitId: Id };

export const PLAN_UNIT_CHANGES = ['created', 'renamed', 'moved', 'closed'] as const;
export type UnitChange = (typeof PLAN_UNIT_CHANGES)[number];

export interface ChartNode extends ChartUnit {
  readonly changes: readonly UnitChange[];
  readonly previousName: string | null;
  readonly previousParentId: Id | null;
}

export interface ChartAfter {
  /** The open units after the change (closed ones left out), each with what changed. */
  readonly units: readonly ChartNode[];
  /** The units the plan closes, as they were. */
  readonly closed: readonly ChartUnit[];
}

/** A person the plan moves: the relationship and the unit it goes to (`null` when it keeps its unit). */
export interface PlannedMove {
  readonly relationshipId: Id;
  readonly unitId: Id | null;
}

export interface PlannedAppointment {
  readonly unitId: Id;
  readonly relationshipId: Id;
}

export interface PlanIssue {
  readonly rule: string;
  /** The operation, move or appointment it is about, by position. */
  readonly path: readonly (string | number)[];
  readonly params?: Readonly<Record<string, string | number>>;
}

function parentOf(operation: { readonly parentId?: Id | null; readonly parentRef?: string }, refs: ReadonlyMap<string, Id>): Id | null | undefined {
  if (operation.parentRef !== undefined) return refs.get(operation.parentRef);
  return operation.parentId ?? null;
}

/** The chart after the plan's operations, applied in order. An operation on a unit that is not there is skipped (`planIssues` names it). */
export function chartAfter(before: readonly ChartUnit[], operations: readonly PlanOperation[]): ChartAfter {
  const units = new Map<Id, { unit: ChartUnit; changes: UnitChange[]; previousName: string | null; previousParentId: Id | null }>(
    before.map(unit => [unit.id, { unit, changes: [], previousName: null, previousParentId: null }]),
  );
  const refs = new Map<string, Id>();
  const closed: ChartUnit[] = [];
  for (const operation of operations) {
    switch (operation.op) {
      case 'create': {
        const parentId = parentOf(operation, refs) ?? null;
        refs.set(operation.ref, operation.newId);
        units.set(operation.newId, {
          unit: { id: operation.newId, parentId, name: operation.name, typeCode: operation.typeCode, legalEntityId: operation.legalEntityId ?? null },
          changes: ['created'],
          previousName: null,
          previousParentId: null,
        });
        break;
      }
      case 'rename': {
        const held = units.get(operation.unitId);
        if (!held) break;
        units.set(operation.unitId, { ...held, unit: { ...held.unit, name: operation.name }, changes: [...held.changes, 'renamed'], previousName: held.previousName ?? held.unit.name });
        break;
      }
      case 'move': {
        const held = units.get(operation.unitId);
        const parentId = parentOf(operation, refs);
        if (!held || parentId === undefined) break;
        units.set(operation.unitId, { ...held, unit: { ...held.unit, parentId }, changes: [...held.changes, 'moved'], previousParentId: held.previousParentId ?? held.unit.parentId });
        break;
      }
      case 'close': {
        const held = units.get(operation.unitId);
        if (!held) break;
        closed.push(held.unit);
        units.delete(operation.unitId);
        break;
      }
    }
  }
  return {
    units: [...units.values()].map(held => ({ ...held.unit, changes: held.changes, previousName: held.previousName, previousParentId: held.previousParentId })),
    closed,
  };
}

/** The relationships that would stay in a closing unit: placed there before and not moved to another unit. */
export function peopleLeft(closingUnitIds: readonly Id[], placement: ReadonlyMap<Id, Id | null>, moves: readonly PlannedMove[]): Id[] {
  const target = new Map(moves.map(move => [move.relationshipId, move.unitId]));
  const left: Id[] = [];
  for (const [relationshipId, unitId] of placement) {
    if (unitId === null || !closingUnitIds.includes(unitId)) continue;
    const goes = target.get(relationshipId) ?? null;
    if (goes === null || closingUnitIds.includes(goes)) left.push(relationshipId);
  }
  return left;
}

/** Whether a unit's parents lead back to it on one side. */
function inCycle(unitId: Id, parents: ReadonlyMap<Id, Id | null>): boolean {
  const seen = new Set<Id>();
  let current: Id | null | undefined = parents.get(unitId);
  while (current) {
    if (current === unitId) return true;
    if (seen.has(current)) return false;
    seen.add(current);
    current = parents.get(current);
  }
  return false;
}

/**
 * Everything that refuses the plan on its effective date, against the chart before and where the
 * people sit before. An empty list means the plan may be submitted or applied.
 */
export function planIssues(input: {
  readonly before: readonly ChartUnit[];
  readonly operations: readonly PlanOperation[];
  readonly moves: readonly PlannedMove[];
  readonly appointments: readonly PlannedAppointment[];
  /** The unit each relationship of the units the plan touches is assigned to before. */
  readonly placement: ReadonlyMap<Id, Id | null>;
}): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const open = new Set(input.before.map(unit => unit.id));
  const refs = new Set<string>();
  const closing = new Set<Id>();
  const touched = new Set<Id>();
  input.operations.forEach((operation, index) => {
    const path = ['operations', index];
    if (operation.op === 'create') {
      if (refs.has(operation.ref)) issues.push({ rule: 'duplicate_ref', path: [...path, 'ref'] });
      if (operation.parentRef !== undefined && !refs.has(operation.parentRef)) issues.push({ rule: 'unknown_parent_ref', path: [...path, 'parentRef'] });
      if (operation.parentRef === undefined && operation.parentId && !open.has(operation.parentId)) issues.push({ rule: 'parent_not_open', path: [...path, 'parentId'] });
      if (!operation.name.trim()) issues.push({ rule: 'name_required', path: [...path, 'name'] });
      refs.add(operation.ref);
      return;
    }
    if (!open.has(operation.unitId)) issues.push({ rule: 'unit_not_open', path: [...path, 'unitId'] });
    if (closing.has(operation.unitId)) issues.push({ rule: 'unit_already_closing', path: [...path, 'unitId'] });
    // A unit may be renamed and moved; moving it twice is one move too many.
    if (operation.op === 'move' && touched.has(operation.unitId) && input.operations.slice(0, index).some(item => item.op === 'move' && item.unitId === operation.unitId)) {
      issues.push({ rule: 'unit_moved_twice', path: [...path, 'unitId'] });
    }
    if (operation.op === 'rename' && !operation.name.trim()) issues.push({ rule: 'name_required', path: [...path, 'name'] });
    if (operation.op === 'move' && operation.parentRef !== undefined && !refs.has(operation.parentRef)) issues.push({ rule: 'unknown_parent_ref', path: [...path, 'parentRef'] });
    if (operation.op === 'move' && operation.parentRef === undefined && operation.parentId && !open.has(operation.parentId)) issues.push({ rule: 'parent_not_open', path: [...path, 'parentId'] });
    if (operation.op === 'close') closing.add(operation.unitId);
    touched.add(operation.unitId);
  });

  const after = chartAfter(input.before, input.operations);
  const parents = new Map(after.units.map(unit => [unit.id, unit.parentId]));
  for (const unit of after.units) {
    if (inCycle(unit.id, parents)) issues.push({ rule: 'cycle', path: ['units', unit.id] });
    if (unit.parentId !== null && closing.has(unit.parentId)) issues.push({ rule: 'closing_unit_has_children', path: ['units', unit.parentId], params: { child: unit.name } });
    if (unit.parentId !== null && !parents.has(unit.parentId) && !closing.has(unit.parentId)) issues.push({ rule: 'parent_not_open', path: ['units', unit.id] });
  }
  if (after.units.filter(unit => unit.parentId === null).length > 1) issues.push({ rule: 'one_root', path: ['units'] });

  input.moves.forEach((move, index) => {
    // The plan's people are one `transfer` batch: each changes unit (its reporting mode or Cost Allocation go with it).
    if (move.unitId === null || move.unitId === (input.placement.get(move.relationshipId) ?? null)) {
      issues.push({ rule: 'move_keeps_unit', path: ['moves', index, 'unitId'] });
      return;
    }
    if (closing.has(move.unitId)) issues.push({ rule: 'move_into_closing_unit', path: ['moves', index, 'unitId'] });
    else if (!parents.has(move.unitId)) issues.push({ rule: 'move_into_unknown_unit', path: ['moves', index, 'unitId'] });
  });
  const moved = new Set<Id>();
  input.moves.forEach((move, index) => {
    if (moved.has(move.relationshipId)) issues.push({ rule: 'moved_twice', path: ['moves', index, 'relationshipId'] });
    moved.add(move.relationshipId);
  });
  input.appointments.forEach((appointment, index) => {
    if (closing.has(appointment.unitId)) issues.push({ rule: 'head_of_closing_unit', path: ['appointments', index, 'unitId'] });
    else if (!parents.has(appointment.unitId)) issues.push({ rule: 'head_of_unknown_unit', path: ['appointments', index, 'unitId'] });
  });
  const units = new Set<Id>();
  input.appointments.forEach((appointment, index) => {
    if (units.has(appointment.unitId)) issues.push({ rule: 'two_heads', path: ['appointments', index, 'unitId'] });
    units.add(appointment.unitId);
  });
  const left = peopleLeft([...closing], input.placement, input.moves);
  if (left.length > 0) issues.push({ rule: 'people_left_in_closing_unit', path: ['moves'], params: { count: left.length } });
  return issues;
}

/** The existing units a plan touches: those it renames, moves or closes, the parents it puts units under, and the units whose heads it appoints. */
export function unitsOfPlan(operations: readonly PlanOperation[], appointments: readonly PlannedAppointment[]): Id[] {
  const created = new Set(operations.flatMap(operation => (operation.op === 'create' ? [operation.newId] : [])));
  const ids = new Set<Id>();
  for (const operation of operations) {
    if (operation.op !== 'create') ids.add(operation.unitId);
    if ((operation.op === 'create' || operation.op === 'move') && operation.parentId) ids.add(operation.parentId);
  }
  for (const appointment of appointments) ids.add(appointment.unitId);
  return [...ids].filter(id => !created.has(id));
}

/** The other submitted plans that share a unit with this one. */
export function conflictsWith(unitIds: readonly Id[], others: readonly { readonly id: Id; readonly unitIds: readonly Id[] }[]): { readonly planId: Id; readonly unitIds: readonly Id[] }[] {
  return others
    .map(plan => ({ planId: plan.id, unitIds: plan.unitIds.filter(id => unitIds.includes(id)) }))
    .filter(conflict => conflict.unitIds.length > 0);
}

/** A unit of one side of the chart, as a node of a graph. */
export interface StructureNode {
  readonly id: Id;
  readonly name: string;
  readonly typeCode: string;
  readonly legalEntityId: Id | null;
}

/** A parent-to-child link of one side of the chart. */
export interface StructureEdge {
  readonly id: string;
  readonly source: Id;
  readonly target: Id;
}

/** One side of the chart as nodes and edges, for a canvas to draw as the server computed it. */
export interface PlanStructure {
  readonly nodes: readonly StructureNode[];
  readonly edges: readonly StructureEdge[];
}

/** A side of the chart as nodes and parent-to-child edges; a parent that is not on the side gives no edge. */
export function structureOf(units: readonly ChartUnit[]): PlanStructure {
  const present = new Set(units.map(unit => unit.id));
  return {
    nodes: units.map(unit => ({ id: unit.id, name: unit.name, typeCode: unit.typeCode, legalEntityId: unit.legalEntityId })),
    edges: units.flatMap(unit => (unit.parentId !== null && present.has(unit.parentId) ? [{ id: `${unit.parentId}>${unit.id}`, source: unit.parentId, target: unit.id }] : [])),
  };
}

/** The closing units of a plan. */
export const closingUnits = (operations: readonly PlanOperation[]): Id[] => operations.flatMap(operation => (operation.op === 'close' ? [operation.unitId] : []));
