/**
 * The pure part of the route flow editor: what a new version changes against the version in force,
 * as `DiffPane` groups, a route's stages for a read-only stage track, and the stages a Country Pack
 * locks.
 */
import { describe, expect, it } from 'vitest';
import { type RouteDefinition, publishInput, routeState } from '../../app/kernel/approvals/forms';
import { type RouteSnapshot, lockReason, routeDiff, routeStages, stageSummary } from '../../app/kernel/approvals/route-flow';
import { diffGroups } from '../../app/kernel/visual/diff-rows';

const t = (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key);
const words = { t, profile: (key: string) => `profile:${key}`, fact: (key: string) => `fact:${key}` };

const route: RouteDefinition = {
  stages: [
    { key: 'manager', label: 'Manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' }, due: { amount: 3, unit: 'business_days' } },
    { key: 'committee', label: 'Committee', approvers: [{ kind: 'unit_head' }, { kind: 'profile_holders', profile: 'hr_generalist' }, { kind: 'line_manager', level: 2 }], quorum: { kind: 'n', count: 2 } },
    { key: 'payroll', label: 'Payroll', approvers: [{ kind: 'profile_holders', profile: 'payroll_analyst' }], quorum: { kind: 'any' }, requiredBy: 'br' },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
  expiry: { amount: 45, unit: 'calendar_days' },
};

const inForce: RouteSnapshot = { name: 'Relocation', priority: 5, conditions: [{ fact: 'category', operator: 'eq', value: 'relocation' }], retired: false, definition: route };

const changed = (groups: ReturnType<typeof routeDiff>) => diffGroups(groups).filter(group => group.changed).map(group => [group.key, group.rows.filter(row => row.changed).map(row => row.label)]);

describe('routeDiff', () => {
  it('finds nothing changed in the version as it is', () => {
    expect(changed(routeDiff(inForce, inForce, words))).toEqual([]);
  });

  it('groups the variant, each stage in its new order and the fallback', () => {
    const groups = routeDiff(inForce, inForce, words);
    expect(groups.map(group => group.key)).toEqual(['variant', 'stage:manager', 'stage:committee', 'stage:payroll', 'fallback']);
    expect(groups[1]!.rows.find(row => row.label === 'huvela.approvals.flow.diff.seats')!.after).toBe('huvela.approvals.rules.line_manager {"level":1}');
    expect(groups[4]!.rows.map(row => row.after)).toEqual(['huvela.approvals.rules.profile_holders {"profile":"profile:administrator","fact":""}', 'huvela.approvals.flow.expiry {"count":45}']);
  });

  it('shows a reorder as a change of position of the stages that moved', () => {
    const next: RouteSnapshot = { ...inForce, definition: { ...route, stages: [route.stages[1]!, route.stages[0]!, route.stages[2]!] } };
    const groups = routeDiff(inForce, next, words);
    expect(groups.map(group => group.key)).toEqual(['variant', 'stage:committee', 'stage:manager', 'stage:payroll', 'fallback']);
    expect(changed(groups)).toEqual([['stage:committee', ['huvela.approvals.flow.diff.position']], ['stage:manager', ['huvela.approvals.flow.diff.position']]]);
    expect(groups[1]!.rows[0]).toEqual({
      label: 'huvela.approvals.flow.diff.position',
      before: 'huvela.approvals.flow.diff.position_value {"position":2,"total":3}',
      after: 'huvela.approvals.flow.diff.position_value {"position":1,"total":3}',
    });
  });

  it('marks an added stage, a removed stage and the variant\'s own changes', () => {
    const next: RouteSnapshot = {
      name: 'Relocation and housing',
      priority: 5,
      conditions: [],
      retired: true,
      definition: {
        stages: [route.stages[0]!, { key: 'finance', approvers: [{ kind: 'unit_head' }], quorum: { kind: 'all' }, due: { amount: 2, unit: 'calendar_days' }, reminders: [1] }, route.stages[2]!],
        fallback: { kind: 'unit_head' },
        expiry: null,
      },
    };
    const groups = routeDiff(inForce, next, words);
    expect(groups.map(group => [group.key, group.label])).toEqual([
      ['variant', 'huvela.approvals.flow.diff.variant'],
      ['stage:manager', 'huvela.approvals.flow.diff.stage {"name":"Manager"}'],
      ['stage:finance', 'huvela.approvals.flow.diff.added {"name":"finance"}'],
      ['stage:payroll', 'huvela.approvals.flow.diff.stage {"name":"Payroll"}'],
      ['removed:committee', 'huvela.approvals.flow.diff.removed {"name":"Committee"}'],
      ['fallback', 'huvela.approvals.flow.diff.fallback_group'],
    ]);
    const added = groups[2]!.rows;
    expect(added.every(row => row.before === null)).toBe(true);
    expect(added.find(row => row.label === 'huvela.approvals.flow.diff.due')!.after).toBe('huvela.approvals.flow.due_calendar {"count":2}');
    expect(added.find(row => row.label === 'huvela.approvals.flow.diff.reminder')!.after).toBe('huvela.approvals.flow.reminder {"count":1}');
    expect(groups[4]!.rows.every(row => row.after === null)).toBe(true);
    expect(changed(groups)).toContainEqual(['variant', ['huvela.approvals.flow.diff.name', 'huvela.approvals.flow.diff.conditions', 'huvela.approvals.flow.diff.retired']]);
    expect(groups[0]!.rows[2]).toMatchObject({ before: 'fact:category huvela.approvals.operators.eq relocation', after: 'huvela.approvals.flow.always' });
    expect(changed(groups)).toContainEqual(['fallback', ['huvela.approvals.flow.diff.fallback', 'huvela.approvals.flow.diff.expiry']]);
  });

  it('compares the default route with a new variant drawn from it through the editor', () => {
    const defaults: RouteSnapshot = { name: null, priority: null, conditions: [], retired: false, definition: route };
    const state = routeState(route, { name: 'Night shift' }, t);
    const input = publishInput('approvals.demo_expense', null, state, { category: 'code' });
    const groups = routeDiff(defaults, input, words);
    expect(changed(groups)).toEqual([['variant', ['huvela.approvals.flow.diff.name', 'huvela.approvals.flow.diff.priority']]]);
    expect(groups[0]!.rows[1]).toMatchObject({ before: null, after: '100' });
  });
});

describe('a route drawn on its own', () => {
  it('gives a read-only stage track: nothing reached, seats as actors, the quorum and the pack lock', () => {
    const stages = routeStages(route, words);
    expect(stages.map(stage => [stage.id, stage.label, stage.state])).toEqual([['stage-0', 'Manager', 'waiting'], ['stage-1', 'Committee', 'waiting'], ['stage-2', 'Payroll', 'waiting']]);
    expect(stages[1]).toMatchObject({ quorum: { needed: 2, of: 3 }, stateLabel: 'huvela.approvals.quorum.n {"count":2}' });
    expect(stages[1]!.actors).toHaveLength(3);
    expect(stages[0]).toMatchObject({ quorum: null, lockedReason: null });
    expect(stages[2]!.lockedReason).toBe('huvela.approvals.track.locked {"pack":"BR"}');
  });

  it('locks a stage the pack requires even when the route does not mark it', () => {
    expect(lockReason({ key: 'payroll', requiredBy: '' }, [{ pack: 'br', key: 'payroll' }], t)).toBe('huvela.approvals.track.locked {"pack":"BR"}');
    expect(lockReason({ key: 'manager', requiredBy: '' }, [{ pack: 'br', key: 'payroll' }], t)).toBeNull();
    expect(routeStages(route, words, [{ pack: 'br', key: 'manager' }])[0]!.lockedReason).toBe('huvela.approvals.track.locked {"pack":"BR"}');
  });

  it('puts a stage in words for its card', () => {
    expect(stageSummary(route.stages[0]!, words)).toEqual({
      name: 'Manager',
      seats: ['huvela.approvals.rules.line_manager {"level":1}'],
      quorum: 'huvela.approvals.quorum.all',
      due: 'huvela.approvals.flow.due_business {"count":3}',
      reminder: null,
      escalation: null,
      conditions: null,
    });
  });
});
