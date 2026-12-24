/**
 * The goal screens' pure helpers (`app/areas/goals/{cycles,plans}/model.ts`): progress shown only
 * when measured, cards grouped by owner, the cycle a list opens on, the form inputs the routes take,
 * and where a refusal lands on the forms.
 */
import { describe, expect, it } from 'vitest';
import { type CycleView, NO_PARENT, cycleFieldOf, cycleInput, cycleState, defaultCycle, placeRefusal } from '../../app/areas/goals/cycles/model';
import {
  type GoalCard, draftInput, draftableCycles, formatMeasure, goalFieldOf, goalState, groupByOwner, newKeyResult, progressPercent,
} from '../../app/areas/goals/plans/model';

const cycle = (id: string, over: Partial<CycleView> = {}): CycleView => ({
  id,
  code: id,
  name: id,
  startsOn: '2026-01-01',
  endsOn: '2026-12-31',
  parentId: null,
  parentName: null,
  scope: { kind: 'organization', unitId: null, legalEntityId: null, label: null },
  timeZone: 'America/Sao_Paulo',
  planLockOn: '2026-02-15',
  closingOpensOn: '2026-12-01',
  settings: {
    approval: 'none',
    goalWeights: false,
    updateCadence: 'biweekly',
    graceDays: 3,
    notifyManagerOfStale: true,
    secondAssessment: 'optional',
    managerDeclaresStatus: false,
    personGoalVisibility: 'restricted',
    lateGoals: 'allow',
    organizationReviewerRelationshipId: null,
  },
  state: 'open',
  phase: 'execution',
  version: 1,
  ...over,
});

const card = (id: string, owner: GoalCard['owner'], progress: GoalCard['progress']): Pick<GoalCard, 'id' | 'owner' | 'progress'> => ({ id, owner, progress });
const unit = (unitId: string, label: string): GoalCard['owner'] => ({ kind: 'org_unit', unitId, relationshipId: null, personId: null, label });

describe('a goal\'s progress', () => {
  it('is a whole percentage when measured, and null (never 0) when not measured or hidden', () => {
    expect(progressPercent({ progress: { value: 0.456, coverage: 1 } })).toBe(46);
    expect(progressPercent({ progress: { value: 0, coverage: 1 } })).toBe(0);
    expect(progressPercent({ progress: { value: null, coverage: 0 } })).toBeNull();
    expect(progressPercent({ progress: null })).toBeNull();
  });
});

describe('a list of collective goals', () => {
  it('groups by owner: the Organization first, then units by name', () => {
    const groups = groupByOwner([
      card('a', unit('u2', 'Tecnologia'), null),
      card('b', { kind: 'organization', unitId: null, relationshipId: null, personId: null, label: null }, null),
      card('c', unit('u1', 'Fábrica Manaus'), null),
      card('d', unit('u2', 'Tecnologia'), null),
    ]);
    expect(groups.map(group => [group.key, group.cards.map(item => item.id)])).toEqual([['organization', ['b']], ['u1', ['c']], ['u2', ['a', 'd']]]);
  });

  it('opens on the latest open Organization-wide cycle with no parent', () => {
    const cycles = [
      cycle('year'),
      cycle('q4', { startsOn: '2026-10-01', parentId: 'year' }),
      cycle('plant', { startsOn: '2026-07-01', scope: { kind: 'org_unit', unitId: 'u1', legalEntityId: null, label: 'Fábrica' } }),
      cycle('old', { startsOn: '2025-01-01', endsOn: '2025-12-31', state: 'closed', phase: 'closed' }),
    ];
    expect(defaultCycle(cycles)?.id).toBe('year');
    expect(defaultCycle([cycles[1]!])?.id).toBe('q4');
    expect(defaultCycle([])).toBeNull();
    expect(draftableCycles([...cycles, cycle('closing', { phase: 'closing' })]).map(item => item.id)).toEqual(['q4', 'plant', 'year']);
  });
});

describe('the goal form', () => {
  it('drafts a person goal without an Accountable, sending only the fields each Key Result kind uses', () => {
    const state = goalState(null, { cycleId: 'year', relationshipId: 'r1' });
    state.title = '  Reduzir o retrabalho ';
    state.accountableRelationshipId = 'r9';
    state.keyResults = [
      { ...newKeyResult(), title: 'Retrabalho', kind: 'percentage', direction: 'decrease', startValue: '6', targetValue: '2', unitLabel: 'ignored' },
      { ...newKeyResult(), title: 'Inspeções', kind: 'percentage', direction: 'maintain', bound: 'at_least', lowerValue: '95', upperValue: '99' },
      { ...newKeyResult(), title: 'Trilha', kind: 'milestone', milestones: ['Módulo 1', ' ', 'Avaliação'] },
      { ...newKeyResult(), title: 'Conferência', kind: 'binary' },
    ];
    const input = draftInput(state);
    expect(input.owner).toEqual({ kind: 'relationship', relationshipId: 'r1' });
    expect(input.accountableRelationshipId).toBeNull();
    expect(input.definition.title).toBe('Reduzir o retrabalho');
    expect(input.definition.description).toBeNull();
    expect(input.definition.keyResults).toEqual([
      { title: 'Retrabalho', kind: 'percentage', direction: 'decrease', unitLabel: null, currency: null, startValue: '6', targetValue: '2' },
      { title: 'Inspeções', kind: 'percentage', direction: 'maintain', unitLabel: null, currency: null, bound: 'at_least', lowerValue: '95', upperValue: null, observationCadence: 'monthly' },
      { title: 'Trilha', kind: 'milestone', milestones: [{ title: 'Módulo 1' }, { title: 'Avaliação' }] },
      { title: 'Conferência', kind: 'binary' },
    ]);
  });

  it('drafts a unit goal with its Accountable', () => {
    const state = goalState(null, { cycleId: 'year', ownerKind: 'org_unit', unitId: 'u1' });
    state.title = 'Meta da unidade';
    state.accountableRelationshipId = 'r9';
    expect(draftInput(state)).toMatchObject({ owner: { kind: 'org_unit', unitId: 'u1' }, accountableRelationshipId: 'r9' });
  });

  it('puts a refusal on the field it names, or in the strip', () => {
    expect(goalFieldOf('definition.keyResults.1.targetValue')).toBe('keyResults.1.targetValue');
    expect(goalFieldOf('definition.keyResults.0.milestones.2.title')).toBe('keyResults.0.milestones.2');
    expect(goalFieldOf('definition.title')).toBe('title');
    expect(goalFieldOf('owner.unitId')).toBe('unitId');
    expect(goalFieldOf('definition.startsOn')).toBeNull();
    expect(placeRefusal(['definition.startsOn'], goalFieldOf)).toEqual({ fields: [], strip: true });
    expect(placeRefusal(['visibility', 'visibility'], goalFieldOf)).toEqual({ fields: ['visibility'], strip: false });
  });

  it('shows a value in the reader\'s locale with its unit', () => {
    expect(formatMeasure('3.5', { kind: 'percentage', currency: null, unitLabel: null }, 'en')).toBe('3.5 %');
    expect(formatMeasure('14', { kind: 'number', currency: null, unitLabel: 'horas' }, 'pt-br')).toBe('14 horas');
    expect(formatMeasure(null, { kind: 'number', currency: null, unitLabel: null }, 'en')).toBe('—');
    expect(formatMeasure('4000000', { kind: 'currency', currency: 'EUR', unitLabel: null }, 'en')).toContain('4,000,000');
  });
});

describe('the cycle form', () => {
  it('sends the scope it names and no parent for "none"', () => {
    const state = cycleState(null, { timeZone: 'America/Manaus' });
    expect(state.parentId).toBe(NO_PARENT);
    Object.assign(state, { code: 'h2', name: ' 2º semestre ', startsOn: '2026-07-01', endsOn: '2026-12-31', planLockOn: '2026-07-31', closingOpensOn: '2026-12-01', scopeKind: 'org_unit', scopeUnitId: 'u1' });
    const input = cycleInput(state);
    expect(input).toMatchObject({ name: '2º semestre', parentId: null, scope: { kind: 'org_unit', unitId: 'u1' }, timeZone: 'America/Manaus' });
    expect(input.settings).toEqual({ approval: 'none', goalWeights: false, updateCadence: 'biweekly', graceDays: 3, personGoalVisibility: 'restricted' });
    expect(cycleState(cycle('year', { parentId: 'root' }), { timeZone: 'UTC' }).parentId).toBe('root');
  });

  it('maps a refusal on the settings or the scope to its field', () => {
    expect(cycleFieldOf('settings.graceDays')).toBe('graceDays');
    expect(cycleFieldOf('scope.unitId')).toBe('scopeUnitId');
    expect(cycleFieldOf('planLockOn')).toBe('planLockOn');
    expect(cycleFieldOf('somethingElse')).toBeNull();
  });
});
