/**
 * The pure rules of the Reorganization planner: the operation stack with undo and redo, what
 * changed between the two sides of the chart, the graphs the canvas draws, what a unit's menu
 * offers and what refuses a dropped unit, and the plan's steps turned back into the payload of the
 * plan commands.
 */
import { describe, expect, it } from 'vitest';
import {
  type PlanStep, changedNodes, destinationChoices, dropRefusal, freshRef, operationStack, overlayGraph, parentChoices, payloadOf, refOf, sideGraph, stepFor, stepText, stepsOf,
  treeOrder, unitOfStep, verbsFor, withDependents,
} from '../../app/areas/people/movements/reorganizations/planner';
import type { PlanStructure, ReorganizationView } from '../../app/areas/people/movements/reorganizations/types';

const node = (id: string, name = id) => ({ id, name, typeCode: 'department', legalEntityId: null });
const edge = (source: string, target: string) => ({ id: `${source}>${target}`, source, target });

/** The group, Commercial with Sales and Marketing under it, and Plant with Maintenance under it. */
const BEFORE: PlanStructure = {
  nodes: [node('group'), node('commercial'), node('sales', 'Vendas'), node('marketing'), node('plant'), node('maintenance'), node('operations')],
  edges: [edge('group', 'commercial'), edge('commercial', 'sales'), edge('commercial', 'marketing'), edge('group', 'operations'), edge('operations', 'plant'), edge('plant', 'maintenance')],
};
/** Marketing closed into Sales (renamed), a team created under Commercial, Maintenance moved under Operations. */
const AFTER: PlanStructure = {
  nodes: [node('group'), node('commercial'), node('sales', 'Vendas e Marketing'), node('plant'), node('maintenance'), node('operations'), node('intel', 'Inteligência')],
  edges: [edge('group', 'commercial'), edge('commercial', 'sales'), edge('group', 'operations'), edge('operations', 'plant'), edge('operations', 'maintenance'), edge('commercial', 'intel')],
};

const STEPS: PlanStep[] = [
  { operation: { op: 'rename', unitId: 'sales', name: 'Vendas e Marketing' }, moveTo: null },
  { operation: { op: 'close', unitId: 'marketing' }, moveTo: 'sales' },
  { operation: { op: 'create', ref: 'intel', newId: 'intel', name: 'Inteligência', typeCode: 'team', parentId: 'commercial' }, moveTo: null },
  { operation: { op: 'move', unitId: 'maintenance', parentId: 'operations' }, moveTo: null },
];

const VIEW: Pick<ReorganizationView, 'name' | 'effectiveDate' | 'note' | 'operations' | 'moves' | 'appointments'> = {
  name: 'Plano',
  effectiveDate: '2027-01-01',
  note: null,
  operations: STEPS.map(step => step.operation),
  moves: [
    { relationshipId: 'ana', displayName: 'Ana', fromUnitId: 'marketing', toUnitId: 'sales', changes: { assignment: { unitId: 'sales' } } },
    { relationshipId: 'bia', displayName: 'Bia', fromUnitId: 'marketing', toUnitId: 'sales', changes: { assignment: { unitId: 'sales' } } },
    { relationshipId: 'caio', displayName: 'Caio', fromUnitId: 'plant', toUnitId: 'operations', changes: { assignment: { unitId: 'operations' } } },
  ],
  appointments: [{ unitId: 'sales', relationshipId: 'caio', displayName: 'Caio' }],
};

describe('the operation stack', () => {
  it('applies, undoes and redoes in order', () => {
    let stack = operationStack.of(['a', 'b']);
    stack = operationStack.apply(stack, 'c');
    expect(stack.applied).toEqual(['a', 'b', 'c']);
    stack = operationStack.undo(operationStack.undo(stack));
    expect(stack).toEqual({ applied: ['a'], undone: ['b', 'c'] });
    expect(operationStack.canRedo(stack)).toBe(true);
    stack = operationStack.redo(stack);
    expect(stack).toEqual({ applied: ['a', 'b'], undone: ['c'] });
  });

  it('forgets what was undone once something new is applied or removed', () => {
    const undone = operationStack.undo(operationStack.of(['a', 'b']));
    expect(operationStack.apply(undone, 'x')).toEqual({ applied: ['a', 'x'], undone: [] });
    expect(operationStack.remove(operationStack.of(['a', 'b', 'c']), [0, 2])).toEqual({ applied: ['b'], undone: [] });
  });

  it('does nothing past either end', () => {
    const empty = operationStack.of<string>([]);
    expect(operationStack.canUndo(empty)).toBe(false);
    expect(operationStack.undo(empty)).toBe(empty);
    expect(operationStack.redo(empty)).toBe(empty);
  });
});

describe('what changed between the two sides', () => {
  it('marks added, removed, moved and renamed units, and leaves the rest out', () => {
    const diff = changedNodes(BEFORE, AFTER);
    expect(Object.fromEntries([...diff].map(([id, held]) => [id, held.changes]))).toEqual({
      sales: ['renamed'],
      marketing: ['removed'],
      maintenance: ['moved'],
      intel: ['added'],
    });
    expect(diff.get('sales')!.previousName).toBe('Vendas');
    expect(diff.get('maintenance')!.previousParentId).toBe('plant');
  });
});

describe('the graphs the canvas draws', () => {
  const diff = changedNodes(BEFORE, AFTER);

  it('draws each side with only the changes that side can show', () => {
    const before = sideGraph(BEFORE, diff, 'before');
    expect(before.nodes.find(item => item.id === 'marketing')!.data.changes).toEqual(['removed']);
    expect(before.nodes.some(item => item.id === 'intel')).toBe(false);
    const after = sideGraph(AFTER, diff, 'after');
    expect(after.nodes.find(item => item.id === 'intel')!.data.changes).toEqual(['added']);
    expect(after.edges.every(item => item.style === 'solid')).toBe(true);
  });

  it('lays the proposed chart over the current one: removed units in their old place, a dashed link from the old parent', () => {
    const overlay = overlayGraph(BEFORE, AFTER, diff);
    expect(overlay.nodes.map(item => item.id).sort()).toEqual(['commercial', 'group', 'intel', 'maintenance', 'marketing', 'operations', 'plant', 'sales']);
    expect(overlay.edges).toContainEqual({ id: 'commercial>marketing', source: 'commercial', target: 'marketing', style: 'solid' });
    expect(overlay.edges).toContainEqual({ id: 'was:plant>maintenance', source: 'plant', target: 'maintenance', style: 'dashed' });
    expect(overlay.edges.filter(item => item.target === 'maintenance' && item.style === 'solid')).toEqual([{ id: 'operations>maintenance', source: 'operations', target: 'maintenance', style: 'solid' }]);
  });

  it('lists a graph in tree order for the list twin, ignoring dashed links', () => {
    const rows = treeOrder(overlayGraph(BEFORE, AFTER, diff), item => item.data.unit.name);
    expect(rows.map(row => `${row.depth}:${row.node.id}`)).toEqual(['0:group', '1:commercial', '2:intel', '2:marketing', '2:sales', '1:operations', '2:maintenance', '2:plant']);
  });
});

describe('what the canvas offers', () => {
  const diff = changedNodes(BEFORE, AFTER);

  it('offers a removed unit nothing, a created one sub-units, and an existing one the rest', () => {
    expect(verbsFor(AFTER, STEPS, diff, 'marketing')).toEqual([]);
    expect(verbsFor(AFTER, STEPS, diff, 'intel')).toEqual(['create']);
    expect(verbsFor(AFTER, STEPS, diff, 'plant')).toEqual(['create', 'rename', 'move', 'close']);
    // Moved once already; Commercial still has units under it.
    expect(verbsFor(AFTER, STEPS, diff, 'maintenance')).toEqual(['create', 'rename', 'close']);
    expect(verbsFor(AFTER, STEPS, diff, 'commercial')).toEqual(['create', 'rename', 'move']);
  });

  it('refuses a drop before the form opens', () => {
    expect(dropRefusal(AFTER, STEPS, diff, 'plant', 'plant')).toBe('itself');
    expect(dropRefusal(AFTER, STEPS, diff, 'intel', 'group')).toBe('not_movable');
    expect(dropRefusal(AFTER, STEPS, diff, 'plant', 'marketing')).toBe('target_removed');
    expect(dropRefusal(AFTER, STEPS, diff, 'operations', 'plant')).toBe('inside');
    expect(dropRefusal(AFTER, STEPS, diff, 'plant', 'operations')).toBe('same_parent');
    expect(dropRefusal(AFTER, STEPS, diff, 'maintenance', 'commercial')).toBe('already_moved');
    expect(dropRefusal(AFTER, STEPS, diff, 'plant', 'commercial')).toBeNull();
  });

  it('offers parents outside the unit\'s own branch, and destinations other than the closing unit', () => {
    expect(parentChoices(AFTER, 'operations').map(item => item.id).sort()).toEqual(['commercial', 'group', 'intel', 'sales']);
    expect(destinationChoices(AFTER, 'sales').some(item => item.id === 'sales')).toBe(false);
  });
});

describe('steps and the payload of the plan commands', () => {
  it('reads where each closing unit\'s people go from the plan\'s moves', () => {
    expect(stepsOf(VIEW).map(step => step.moveTo)).toEqual([null, 'sales', null, null]);
  });

  it('leaves the people of a closing unit to the server, keeps the rest, and drops them with an undone closure', () => {
    const payload = payloadOf(VIEW, STEPS);
    expect(payload.unitMoves).toEqual([{ fromUnitId: 'marketing', toUnitId: 'sales' }]);
    expect(payload.moves.map(move => move.relationshipId)).toEqual(['caio']);
    expect(payload.appointments).toEqual([{ unitId: 'sales', relationshipId: 'caio' }]);
    const undone = payloadOf(VIEW, STEPS.filter(step => step.operation.op !== 'close'));
    expect(undone.unitMoves).toEqual([]);
    expect(undone.moves.map(move => move.relationshipId)).toEqual(['caio']);
    expect(undone.operations.map(operation => operation.op)).toEqual(['rename', 'create', 'move']);
  });

  it('takes the plan\'s details from the form when given', () => {
    expect(payloadOf(VIEW, STEPS, { name: 'Outro', note: '' })).toMatchObject({ name: 'Outro', note: '', effectiveDate: '2027-01-01' });
  });

  it('names a unit the plan creates by its reference', () => {
    expect(refOf(STEPS, 'intel')).toBe('intel');
    expect(stepFor({ verb: 'create', unitId: 'intel', name: ' Dados ', typeCode: 'team' }, STEPS).operation).toEqual({ op: 'create', ref: 'unit-5', name: 'Dados', typeCode: 'team', parentRef: 'intel' });
    expect(stepFor({ verb: 'move', unitId: 'plant', parentId: 'intel' }, STEPS).operation).toEqual({ op: 'move', unitId: 'plant', parentRef: 'intel' });
    expect(stepFor({ verb: 'move', unitId: 'plant', parentId: 'group' }, STEPS).operation).toEqual({ op: 'move', unitId: 'plant', parentId: 'group' });
    expect(stepFor({ verb: 'close', unitId: 'plant', moveTo: 'operations' }, STEPS)).toEqual({ operation: { op: 'close', unitId: 'plant' }, moveTo: 'operations' });
    expect(freshRef([...STEPS, { operation: { op: 'create', ref: 'unit-5', name: 'X', typeCode: 'team', parentId: 'group' }, moveTo: null }])).toBe('unit-6');
  });

  it('removes a created unit with the steps placed under it', () => {
    const steps: PlanStep[] = [
      ...STEPS,
      { operation: { op: 'create', ref: 'data', name: 'Dados', typeCode: 'team', parentRef: 'intel' }, moveTo: null },
      { operation: { op: 'move', unitId: 'plant', parentRef: 'data' }, moveTo: null },
    ];
    expect(withDependents(steps, 2)).toEqual([2, 4, 5]);
    expect(withDependents(steps, 0)).toEqual([0]);
  });
});

describe('a step in words', () => {
  const names: Record<string, string> = { sales: 'Vendas', marketing: 'Marketing', commercial: 'Comercial', maintenance: 'Manutenção', operations: 'Operações' };
  const nameOf = (id: string | null) => (id === null ? '?' : names[id] ?? '?');

  it('names the units of each step, a created parent by its step', () => {
    expect(STEPS.map(step => stepText(step, STEPS, nameOf))).toEqual([
      { key: 'rename', params: { unit: 'Vendas', name: 'Vendas e Marketing' } },
      { key: 'close_to', params: { unit: 'Marketing', target: 'Vendas' } },
      { key: 'create', params: { name: 'Inteligência', parent: 'Comercial' } },
      { key: 'move', params: { unit: 'Manutenção', parent: 'Operações' } },
    ]);
    const under: PlanStep = { operation: { op: 'create', ref: 'data', name: 'Dados', typeCode: 'team', parentRef: 'intel' }, moveTo: null };
    expect(stepText(under, [...STEPS, under], nameOf).params.parent).toBe('Inteligência');
    expect(stepText({ operation: { op: 'close', unitId: 'sales' }, moveTo: null }, STEPS, nameOf)).toEqual({ key: 'close', params: { unit: 'Vendas' } });
  });

  it('knows the unit a step is about', () => {
    expect(STEPS.map(unitOfStep)).toEqual(['sales', 'marketing', 'intel', 'maintenance']);
    expect(unitOfStep({ operation: { op: 'create', ref: 'x', name: 'X', typeCode: 'team' }, moveTo: null })).toBeNull();
  });
});
