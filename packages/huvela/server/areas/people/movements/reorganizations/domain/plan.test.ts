import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../../kernel/ids';
import { type ChartUnit, type PlanOperation, chartAfter, closingUnits, conflictsWith, peopleLeft, planIssues, structureOf, unitsOfPlan } from './plan';
import { HOLDING_STATES, isEditable } from './states';

const id = (name: string) => name as Id;
const unit = (name: string, parentId: string | null): ChartUnit => ({ id: id(name), parentId: parentId === null ? null : id(parentId), name, typeCode: 'department', legalEntityId: null });
const BEFORE = [unit('group', null), unit('commercial', 'group'), unit('sales', 'commercial'), unit('marketing', 'commercial')];
const MERGE: PlanOperation[] = [
  { op: 'rename', unitId: id('sales'), name: 'Vendas e Marketing' },
  { op: 'close', unitId: id('marketing') },
];
const [ana, bia, caio] = [id('ana'), id('bia'), id('caio')];
const placement = new Map<Id, Id | null>([[ana, id('marketing')], [bia, id('marketing')], [caio, id('sales')]]);

describe('the chart before and after', () => {
  it('renames, moves, creates and closes units in order, marking what changed', () => {
    const after = chartAfter(BEFORE, [
      ...MERGE,
      { op: 'create', ref: 'digital', newId: id('digital'), name: 'Digital', typeCode: 'team', parentId: id('sales') },
      { op: 'move', unitId: id('sales'), parentId: id('group') },
    ]);
    expect(after.closed.map(item => item.id)).toEqual(['marketing']);
    expect(after.units.find(item => item.id === 'sales')).toMatchObject({ name: 'Vendas e Marketing', parentId: 'group', changes: ['renamed', 'moved'], previousName: 'sales', previousParentId: 'commercial' });
    expect(after.units.find(item => item.id === 'digital')).toMatchObject({ parentId: 'sales', changes: ['created'] });
    expect(after.units.some(item => item.id === 'marketing')).toBe(false);
  });

  it('lists the people who would be left in a closing unit', () => {
    expect(peopleLeft(closingUnits(MERGE), placement, [{ relationshipId: ana, unitId: id('sales') }])).toEqual([bia]);
    expect(peopleLeft(closingUnits(MERGE), placement, [{ relationshipId: ana, unitId: id('sales') }, { relationshipId: bia, unitId: id('sales') }])).toEqual([]);
  });
});

describe('the plan\'s issues', () => {
  it('accepts a merge that moves everyone out of the closing unit', () => {
    expect(planIssues({ before: BEFORE, operations: MERGE, moves: [{ relationshipId: ana, unitId: id('sales') }, { relationshipId: bia, unitId: id('sales') }], appointments: [], placement })).toEqual([]);
  });

  it('refuses people left behind, moves into a closing unit or nowhere, and a head of a closing unit', () => {
    const issues = planIssues({
      before: BEFORE,
      operations: MERGE,
      moves: [{ relationshipId: caio, unitId: id('marketing') }, { relationshipId: ana, unitId: id('marketing') }],
      appointments: [{ unitId: id('marketing'), relationshipId: caio }],
      placement,
    });
    expect(issues.map(issue => issue.rule).sort()).toEqual(['head_of_closing_unit', 'move_into_closing_unit', 'move_keeps_unit', 'people_left_in_closing_unit']);
  });

  it('refuses a closing unit that keeps sub-units, a cycle and operations on units that are not open', () => {
    expect(planIssues({ before: BEFORE, operations: [{ op: 'close', unitId: id('commercial') }], moves: [], appointments: [], placement: new Map() }).map(issue => issue.rule)).toContain('closing_unit_has_children');
    expect(planIssues({ before: BEFORE, operations: [{ op: 'move', unitId: id('commercial'), parentId: id('sales') }], moves: [], appointments: [], placement: new Map() }).map(issue => issue.rule)).toContain('cycle');
    expect(planIssues({ before: BEFORE, operations: [{ op: 'rename', unitId: id('gone'), name: 'X' }], moves: [], appointments: [], placement: new Map() }).map(issue => issue.rule)).toEqual(['unit_not_open']);
  });
});

describe('one submitted plan per unit', () => {
  it('knows the existing units a plan touches, not the ones it creates', () => {
    expect(unitsOfPlan([...MERGE, { op: 'create', ref: 'x', newId: id('x'), name: 'X', typeCode: 'team', parentId: id('commercial') }], [{ unitId: id('x'), relationshipId: ana }]).sort()).toEqual(['commercial', 'marketing', 'sales']);
  });

  it('finds the submitted plans that share a unit', () => {
    expect(conflictsWith([id('sales'), id('marketing')], [{ id: id('p1'), unitIds: [id('sales')] }, { id: id('p2'), unitIds: [id('people')] }])).toEqual([{ planId: 'p1', unitIds: ['sales'] }]);
  });

  it('holds units only while submitted, and edits only drafts', () => {
    expect(HOLDING_STATES).toEqual(['pending']);
    expect(isEditable('draft')).toBe(true);
    expect(isEditable('pending')).toBe(false);
  });
});

describe('each side as nodes and edges', () => {
  it('gives one node per unit and one edge per parent on the same side', () => {
    const after = chartAfter(BEFORE, MERGE);
    expect(structureOf(BEFORE).edges.map(edge => edge.id)).toEqual(['group>commercial', 'commercial>sales', 'commercial>marketing']);
    const side = structureOf(after.units);
    expect(side.nodes.map(node => node.id)).toEqual(['group', 'commercial', 'sales']);
    expect(side.nodes.find(node => node.id === 'sales')).toEqual({ id: 'sales', name: 'Vendas e Marketing', typeCode: 'department', legalEntityId: null });
    expect(side.edges).toEqual([{ id: 'group>commercial', source: 'group', target: 'commercial' }, { id: 'commercial>sales', source: 'commercial', target: 'sales' }]);
  });

  it('leaves out an edge to a parent that is not on the side', () => {
    expect(structureOf([unit('orphan', 'gone')]).edges).toEqual([]);
  });
});
