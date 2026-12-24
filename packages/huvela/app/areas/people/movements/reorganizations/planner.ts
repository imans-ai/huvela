/**
 * The pure part of the Reorganization planner: the operation stack with undo and redo, what changed
 * between the two sides of the chart, the graphs the canvas draws, what refuses a dropped unit
 * before the form opens, and the plan's steps turned back into the payload of the plan commands. No
 * Nuxt or Vue runtime import; tested in `test/client/people-reorganizations.test.ts`.
 *
 * The canvas writes nothing: every step goes through `changeReorganization`, and the chart drawn is
 * the one the server computed from the plan's rows (`structures`).
 */
import type { GraphEdge, GraphNode } from '../../../../kernel/visual';
import type { PlanOperation, PlanPayload, PlanStructure, ReorganizationView, StructureNode } from './types';

// ---------------------------------------------------------------------------------------------
// The operation stack

/** Operations in the order they apply, and the ones undone, most recent first, for redo. */
export interface OperationStack<T> {
  readonly applied: readonly T[];
  readonly undone: readonly T[];
}

/** Apply, undo, redo and remove over a list of operations. Each returns a new stack. */
export const operationStack = {
  of<T>(items: readonly T[]): OperationStack<T> {
    return { applied: [...items], undone: [] };
  },
  /** Adds an operation at the end; what was undone can no longer be redone. */
  apply<T>(stack: OperationStack<T>, item: T): OperationStack<T> {
    return { applied: [...stack.applied, item], undone: [] };
  },
  undo<T>(stack: OperationStack<T>): OperationStack<T> {
    const last = stack.applied.at(-1);
    if (last === undefined) return stack;
    return { applied: stack.applied.slice(0, -1), undone: [last, ...stack.undone] };
  },
  redo<T>(stack: OperationStack<T>): OperationStack<T> {
    const [next, ...rest] = stack.undone;
    if (next === undefined) return stack;
    return { applied: [...stack.applied, next], undone: rest };
  },
  /** Takes out the operations at `indexes` (from the list); redo is cleared. */
  remove<T>(stack: OperationStack<T>, indexes: readonly number[]): OperationStack<T> {
    const out = new Set(indexes);
    return { applied: stack.applied.filter((_, index) => !out.has(index)), undone: [] };
  },
  canUndo<T>(stack: OperationStack<T>): boolean {
    return stack.applied.length > 0;
  },
  canRedo<T>(stack: OperationStack<T>): boolean {
    return stack.undone.length > 0;
  },
};

// ---------------------------------------------------------------------------------------------
// The plan's steps and the payload of the plan commands

/** A unit operation of the plan; a closure also says where the closing unit's people go. */
export interface PlanStep {
  readonly operation: PlanOperation;
  readonly moveTo: string | null;
}

type PlanRows = Pick<ReorganizationView, 'name' | 'effectiveDate' | 'note' | 'operations' | 'moves' | 'appointments'>;

/** The unit every person moved out of `unitId` goes to, when they all go to one. */
function commonTarget(moves: PlanRows['moves'], unitId: string): string | null {
  const targets = new Set(moves.filter(move => move.fromUnitId === unitId).map(move => move.toUnitId));
  if (targets.size !== 1) return null;
  return [...targets][0] ?? null;
}

/** A plan's operations as steps, each closure with where its people go. */
export function stepsOf(view: Pick<PlanRows, 'operations' | 'moves'>): PlanStep[] {
  return view.operations.map(operation => ({ operation, moveTo: operation.op === 'close' ? commonTarget(view.moves, operation.unitId) : null }));
}

/**
 * The payload that saves a plan with `steps` as its operations. The people moved out of a closing
 * unit into the unit its step names are left to the server, which moves everyone assigned to the
 * closing unit on the date (`unitMoves`); a closure undone takes its people moves with it. Other
 * people moves and the head appointments are kept, unless `details` replaces them.
 */
export function payloadOf(view: PlanRows, steps: readonly PlanStep[], details: Partial<Pick<PlanPayload, 'name' | 'effectiveDate' | 'note' | 'appointments'>> = {}): PlanPayload {
  const closures = [...stepsOf(view), ...steps].filter(step => step.operation.op === 'close' && step.moveTo !== null);
  const generated = (move: PlanRows['moves'][number]) => closures.some(step => step.operation.op === 'close' && step.operation.unitId === move.fromUnitId && step.moveTo === move.toUnitId);
  return {
    name: details.name ?? view.name,
    effectiveDate: details.effectiveDate ?? view.effectiveDate,
    operations: steps.map(step => step.operation),
    moves: view.moves.filter(move => !generated(move)).map(move => ({ relationshipId: move.relationshipId, changes: move.changes })),
    appointments: details.appointments ?? view.appointments.map(appointment => ({ unitId: appointment.unitId, relationshipId: appointment.relationshipId })),
    unitMoves: steps.flatMap(step => (step.operation.op === 'close' && step.moveTo !== null ? [{ fromUnitId: step.operation.unitId, toUnitId: step.moveTo }] : [])),
    note: details.note === undefined ? view.note : details.note,
  };
}

/** The reference of the unit a step of the plan creates, by the id the server gave it. */
export function refOf(steps: readonly PlanStep[], unitId: string): string | null {
  for (const step of steps) {
    if (step.operation.op === 'create' && step.operation.newId === unitId) return step.operation.ref;
  }
  return null;
}

/** A reference for a new unit that no step uses yet. */
export function freshRef(steps: readonly PlanStep[]): string {
  const used = new Set(steps.flatMap(step => (step.operation.op === 'create' ? [step.operation.ref] : [])));
  let index = steps.length + 1;
  while (used.has(`unit-${index}`)) index += 1;
  return `unit-${index}`;
}

/** The steps that depend on the unit a creation makes (placed under it by reference), with it, by index. */
export function withDependents(steps: readonly PlanStep[], index: number): number[] {
  const out = new Set([index]);
  const refs = new Set<string>();
  const first = steps[index]?.operation;
  if (first?.op === 'create') refs.add(first.ref);
  steps.forEach((step, position) => {
    const operation = step.operation;
    if (position <= index || (operation.op !== 'create' && operation.op !== 'move') || operation.parentRef === undefined || !refs.has(operation.parentRef)) return;
    out.add(position);
    if (operation.op === 'create') refs.add(operation.ref);
  });
  return [...out].sort((a, b) => a - b);
}

/** What the planner's sheet fills in for one canvas verb. */
export type PlanVerb = 'create' | 'rename' | 'move' | 'close';

export interface StepInput {
  readonly verb: PlanVerb;
  /** The unit the verb is about; for `create`, the parent of the new unit. */
  readonly unitId: string;
  readonly name?: string;
  readonly typeCode?: string;
  /** For `move`: the new parent. */
  readonly parentId?: string | null;
  /** For `close`: where its people go. */
  readonly moveTo?: string | null;
}

/** A step from what the sheet filled in: a unit the plan itself creates is named by its reference. */
export function stepFor(input: StepInput, steps: readonly PlanStep[]): PlanStep {
  const under = (id: string | null | undefined): { parentId?: string | null; parentRef?: string } => {
    if (!id) return { parentId: null };
    const ref = refOf(steps, id);
    return ref === null ? { parentId: id } : { parentRef: ref };
  };
  switch (input.verb) {
    case 'create':
      return { operation: { op: 'create', ref: freshRef(steps), name: (input.name ?? '').trim(), typeCode: input.typeCode || 'department', ...under(input.unitId) }, moveTo: null };
    case 'rename':
      return { operation: { op: 'rename', unitId: input.unitId, name: (input.name ?? '').trim() }, moveTo: null };
    case 'move':
      return { operation: { op: 'move', unitId: input.unitId, ...under(input.parentId) }, moveTo: null };
    case 'close':
      return { operation: { op: 'close', unitId: input.unitId }, moveTo: input.moveTo ?? null };
  }
}

// ---------------------------------------------------------------------------------------------
// What changed between the two sides

export const NODE_CHANGES = ['added', 'removed', 'moved', 'renamed'] as const;
export type NodeChange = (typeof NODE_CHANGES)[number];

export interface NodeDiff {
  readonly changes: readonly NodeChange[];
  readonly previousName: string | null;
  readonly previousParentId: string | null;
}

const parentsOf = (structure: PlanStructure): Map<string, string> => new Map(structure.edges.map(edge => [edge.target, edge.source]));

/** The nodes that differ between the two sides: added, removed, moved (another parent) or renamed. Unchanged nodes are left out. */
export function changedNodes(before: PlanStructure, after: PlanStructure): Map<string, NodeDiff> {
  const was = new Map(before.nodes.map(node => [node.id, node]));
  const is = new Map(after.nodes.map(node => [node.id, node]));
  const parentBefore = parentsOf(before);
  const parentAfter = parentsOf(after);
  const out = new Map<string, NodeDiff>();
  for (const node of after.nodes) {
    const old = was.get(node.id);
    if (!old) {
      out.set(node.id, { changes: ['added'], previousName: null, previousParentId: null });
      continue;
    }
    const changes: NodeChange[] = [];
    const oldParent = parentBefore.get(node.id) ?? null;
    if (oldParent !== (parentAfter.get(node.id) ?? null)) changes.push('moved');
    if (old.name !== node.name) changes.push('renamed');
    if (changes.length > 0) out.set(node.id, { changes, previousName: old.name !== node.name ? old.name : null, previousParentId: changes.includes('moved') ? oldParent : null });
  }
  for (const node of before.nodes) {
    if (!is.has(node.id)) out.set(node.id, { changes: ['removed'], previousName: null, previousParentId: parentBefore.get(node.id) ?? null });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The graphs the canvas draws

/** Which picture a node belongs to: one side of the comparison, or the proposed chart over the current one. */
export type PlanSide = 'before' | 'after' | 'overlay';

export interface PlanNodeData {
  readonly unit: StructureNode;
  /** What the plan does to the unit, as this side shows it. */
  readonly changes: readonly NodeChange[];
  readonly previousName: string | null;
  readonly side: PlanSide;
}

export interface PlanGraph {
  readonly nodes: readonly GraphNode<PlanNodeData>[];
  readonly edges: readonly GraphEdge[];
}

/** The changes a side shows: the chart before cannot show an addition, the chart after cannot show a removal. */
function shownChanges(diff: NodeDiff | undefined, side: PlanSide): NodeChange[] {
  const changes = diff?.changes ?? [];
  if (side === 'before') return changes.filter(change => change !== 'added');
  if (side === 'after') return changes.filter(change => change !== 'removed');
  return [...changes];
}

const solid = (source: string, target: string): GraphEdge => ({ id: `${source}>${target}`, source, target, style: 'solid' });

/** One side of the comparison as the canvas draws it, each node with what changed. */
export function sideGraph(structure: PlanStructure, diff: ReadonlyMap<string, NodeDiff>, side: 'before' | 'after'): PlanGraph {
  return {
    nodes: structure.nodes.map((unit) => {
      const held = diff.get(unit.id);
      return { id: unit.id, label: unit.name, data: { unit, changes: shownChanges(held, side), previousName: held?.previousName ?? null, side } };
    }),
    edges: structure.edges.map(edge => solid(edge.source, edge.target)),
  };
}

/**
 * The proposed chart over the current one: the chart after, plus the units the plan removes in
 * their old place (drawn faint), and a dashed link from a moved unit's old parent (it shapes
 * nothing; the solid links lay the chart out).
 */
export function overlayGraph(before: PlanStructure, after: PlanStructure, diff: ReadonlyMap<string, NodeDiff>): PlanGraph {
  const present = new Set(after.nodes.map(node => node.id));
  const removed = before.nodes.filter(node => !present.has(node.id));
  const drawn = new Set([...present, ...removed.map(node => node.id)]);
  const parentBefore = parentsOf(before);
  const nodes = [...after.nodes, ...removed].map((unit) => {
    const held = diff.get(unit.id);
    return { id: unit.id, label: unit.name, data: { unit, changes: shownChanges(held, 'overlay'), previousName: held?.previousName ?? null, side: 'overlay' as const } };
  });
  const edges: GraphEdge[] = after.edges.map(edge => solid(edge.source, edge.target));
  for (const node of removed) {
    const parent = parentBefore.get(node.id);
    if (parent && drawn.has(parent)) edges.push(solid(parent, node.id));
  }
  for (const [id, held] of diff) {
    if (held.changes.includes('moved') && held.previousParentId && drawn.has(held.previousParentId)) {
      edges.push({ id: `was:${held.previousParentId}>${id}`, source: held.previousParentId, target: id, style: 'dashed' });
    }
  }
  return { nodes, edges };
}

/** A graph's nodes in tree order (solid links), each with its depth, for the list twin. Siblings by name. */
export function treeOrder<D>(graph: { readonly nodes: readonly GraphNode<D>[]; readonly edges: readonly GraphEdge[] }, nameOf: (node: GraphNode<D>) => string): { node: GraphNode<D>; depth: number }[] {
  const ids = new Set(graph.nodes.map(node => node.id));
  const parent = new Map(graph.edges.filter(edge => edge.style === 'solid' && ids.has(edge.source)).map(edge => [edge.target, edge.source]));
  const children = new Map<string | null, GraphNode<D>[]>();
  for (const node of graph.nodes) {
    const key = parent.get(node.id) ?? null;
    children.set(key, [...(children.get(key) ?? []), node]);
  }
  const out: { node: GraphNode<D>; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (key: string | null, depth: number): void => {
    for (const node of [...(children.get(key) ?? [])].sort((a, b) => nameOf(a).localeCompare(nameOf(b)))) {
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      out.push({ node, depth });
      walk(node.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

// ---------------------------------------------------------------------------------------------
// What the canvas offers before the sheet opens

/** The units under `unitId` on a side, itself included. */
function subtree(structure: PlanStructure, unitId: string): Set<string> {
  const out = new Set([unitId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const edge of structure.edges) {
      if (out.has(edge.source) && !out.has(edge.target)) {
        out.add(edge.target);
        grew = true;
      }
    }
  }
  return out;
}

const movedByStep = (steps: readonly PlanStep[], unitId: string) => steps.some(step => step.operation.op === 'move' && step.operation.unitId === unitId);

/**
 * The verbs a unit's menu offers. A unit the plan removes offers none; a unit the plan creates
 * takes sub-units (its other changes are made by changing or removing its step); an existing unit
 * may be renamed, moved once, and closed once nothing stays under it.
 */
export function verbsFor(after: PlanStructure, steps: readonly PlanStep[], diff: ReadonlyMap<string, NodeDiff>, unitId: string): PlanVerb[] {
  const changes = diff.get(unitId)?.changes ?? [];
  if (changes.includes('removed') || !after.nodes.some(node => node.id === unitId)) return [];
  if (changes.includes('added')) return ['create'];
  const verbs: PlanVerb[] = ['create', 'rename'];
  if (!movedByStep(steps, unitId)) verbs.push('move');
  if (!after.edges.some(edge => edge.source === unitId)) verbs.push('close');
  return verbs;
}

export type DropRefusal = 'itself' | 'not_movable' | 'target_removed' | 'inside' | 'same_parent' | 'already_moved';

/**
 * Why a unit dropped on another cannot open the move form: it is the unit itself; the plan creates
 * or removes the unit; the plan removes the target; the target is under the unit (a cycle); it is
 * already there; or the plan moves it already. `null` when the form may open; the server still
 * checks the plan.
 */
export function dropRefusal(after: PlanStructure, steps: readonly PlanStep[], diff: ReadonlyMap<string, NodeDiff>, unitId: string, targetId: string): DropRefusal | null {
  if (unitId === targetId) return 'itself';
  const changes = diff.get(unitId)?.changes ?? [];
  if (changes.includes('added') || changes.includes('removed')) return 'not_movable';
  if (!after.nodes.some(node => node.id === targetId)) return 'target_removed';
  if (subtree(after, unitId).has(targetId)) return 'inside';
  if (after.edges.some(edge => edge.source === targetId && edge.target === unitId)) return 'same_parent';
  if (movedByStep(steps, unitId)) return 'already_moved';
  return null;
}

/** The units a moved unit may go under on the chart after: any but itself and the units under it. */
export function parentChoices(after: PlanStructure, unitId: string): StructureNode[] {
  const below = subtree(after, unitId);
  return after.nodes.filter(node => !below.has(node.id));
}

/** The units a closing unit's people may go to on the chart after: any but itself. */
export function destinationChoices(after: PlanStructure, unitId: string): StructureNode[] {
  return after.nodes.filter(node => node.id !== unitId);
}

// ---------------------------------------------------------------------------------------------
// Icons (a change or a verb is always an icon and a label, never colour alone)

export const CHANGE_ICONS: Readonly<Record<NodeChange, string>> = {
  added: 'i-lucide-circle-plus',
  removed: 'i-lucide-circle-x',
  moved: 'i-lucide-move',
  renamed: 'i-lucide-pencil-line',
};

export const VERB_ICONS: Readonly<Record<PlanVerb, string>> = {
  create: 'i-lucide-folder-plus',
  rename: 'i-lucide-pencil-line',
  move: 'i-lucide-move',
  close: 'i-lucide-folder-x',
};

// ---------------------------------------------------------------------------------------------
// A step in words

/** The copy key of a step under `…planner.steps.` and its parameters. */
export interface StepText {
  readonly key: 'create' | 'rename' | 'move' | 'close' | 'close_to';
  readonly params: Readonly<Record<string, string>>;
}

/** What a step says in the operations list; `nameOf` names a unit by id (a dash or "a unit" when unknown). */
export function stepText(step: PlanStep, steps: readonly PlanStep[], nameOf: (id: string | null) => string): StepText {
  const operation = step.operation;
  const parent = (input: { readonly parentId?: string | null; readonly parentRef?: string }) => {
    if (input.parentRef === undefined) return nameOf(input.parentId ?? null);
    const created = steps.find(item => item.operation.op === 'create' && item.operation.ref === input.parentRef)?.operation;
    return created?.op === 'create' ? created.name : nameOf(null);
  };
  switch (operation.op) {
    case 'create':
      return { key: 'create', params: { name: operation.name, parent: parent(operation) } };
    case 'rename':
      return { key: 'rename', params: { unit: nameOf(operation.unitId), name: operation.name } };
    case 'move':
      return { key: 'move', params: { unit: nameOf(operation.unitId), parent: parent(operation) } };
    case 'close':
      return step.moveTo === null
        ? { key: 'close', params: { unit: nameOf(operation.unitId) } }
        : { key: 'close_to', params: { unit: nameOf(operation.unitId), target: nameOf(step.moveTo) } };
  }
}

/** The unit a step is about (the one it creates, once the server gave it an id). */
export function unitOfStep(step: PlanStep): string | null {
  return step.operation.op === 'create' ? step.operation.newId ?? null : step.operation.unitId;
}
