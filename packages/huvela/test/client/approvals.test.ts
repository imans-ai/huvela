/**
 * The pure part of the approvals screens: a route through the editor's state and back to the route
 * input, the words of rules, quorums and stages, the inputs of the Substitute and away forms, a
 * case's route as the stages of a stage track, and the segments of the cases page's bar.
 */
import { describe, expect, it } from 'vitest';
import {
  CASE_FILTERS, CASE_SEGMENTS, type CaseTrail, type RouteDefinition, SEGMENT_LOOK, type TrailDecision, type TrailStep, awayInput, awaySchema, publishInput, quorumText,
  routeState, ruleText, segmentOf, stageName, substituteInput,
} from '../../app/kernel/approvals/forms';
import { caseStages } from '../../app/kernel/approvals/track';

const t = (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key);

const route: RouteDefinition = {
  stages: [
    { key: 'manager', label: 'huvela.approvals.demo.stages.manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' }, due: { amount: 3, unit: 'business_days' }, reminders: [2], escalation: { kind: 'line_manager', level: 2 } },
    { key: 'hr', label: 'HR', approvers: [{ kind: 'profile_holders', profile: 'hr_generalist', scopeFact: 'destination' }], quorum: { kind: 'n', count: 1 }, conditions: [{ fact: 'amount', operator: 'gt', value: 1000 }] },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
  expiry: { amount: 30, unit: 'calendar_days' },
};

describe('approvals screens', () => {
  it('turns a route into the editor\'s state and back into the same route input', () => {
    const state = routeState(route, { name: 'Large claims', priority: 10, conditions: [{ fact: 'category', operator: 'in', value: ['travel', 'meals'] }] });
    const input = publishInput('approvals.demo_expense', 'large-claims', state, { amount: 'number', category: 'code', destination: 'legal_entity' });
    expect(input).toMatchObject({ requestType: 'approvals.demo_expense', variant: 'large-claims', name: 'Large claims', priority: 10, conditions: [{ fact: 'category', operator: 'in', value: ['travel', 'meals'] }] });
    expect(input.definition).toEqual({
      stages: [
        { key: 'manager', label: 'huvela.approvals.demo.stages.manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' }, conditions: [], due: { amount: 3, unit: 'business_days' }, reminders: [2], escalation: { kind: 'line_manager', level: 2 }, requiredBy: null },
        { key: 'hr', label: 'HR', approvers: [{ kind: 'profile_holders', profile: 'hr_generalist', scopeFact: 'destination', dataClass: null }], quorum: { kind: 'n', count: 1 }, conditions: [{ fact: 'amount', operator: 'gt', value: 1000 }], due: null, reminders: [], escalation: null, requiredBy: null },
      ],
      fallback: { kind: 'profile_holders', profile: 'administrator', scopeFact: null, dataClass: null },
      expiry: { amount: 30, unit: 'calendar_days' },
    });
  });

  it('puts rules, quorums and stage names into words', () => {
    expect(ruleText({ kind: 'line_manager', level: 2 }, t)).toBe('huvela.approvals.rules.line_manager {"level":2}');
    expect(ruleText({ kind: 'profile_holders', profile: 'hr_generalist', scopeFact: 'origin' }, t, { profile: () => 'HR generalist' }))
      .toBe('huvela.approvals.rules.profile_holders_scoped {"profile":"HR generalist","fact":"origin"}');
    expect(quorumText({ kind: 'n', count: 2 }, t)).toBe('huvela.approvals.quorum.n {"count":2}');
    expect(quorumText({ kind: 'any' }, t)).toBe('huvela.approvals.quorum.any');
    expect(stageName({ key: 'manager', label: 'huvela.approvals.demo.stages.manager' }, t)).toBe('huvela.approvals.demo.stages.manager');
    expect(stageName({ key: 'hr', label: ' ' }, t)).toBe('hr');
  });

  it('sends a Substitute for every Request Type when none is chosen', () => {
    expect(substituteInput({ approverPersonId: '', substitutePersonId: 'p-2', from: '2026-11-14', to: '2026-11-20', requestTypes: [], reason: ' ' }))
      .toEqual({ approverPersonId: null, substitutePersonId: 'p-2', from: '2026-11-14', to: '2026-11-20', requestTypes: null, reason: null });
  });

  it('turns the away form into the route input, and refuses an end before the start', () => {
    expect(awayInput({ substitutePersonId: 'p-2', from: '2026-11-20', to: '2026-11-30', reason: ' Férias ' }))
      .toEqual({ substitutePersonId: 'p-2', from: '2026-11-20', to: '2026-11-30', reason: 'Férias' });
    expect(awayInput({ substitutePersonId: 'p-2', from: '2026-11-20', to: '2026-11-30', reason: '' }).reason).toBeNull();
    expect(awaySchema.safeParse({ substitutePersonId: 'p-2', from: '2026-11-20', to: '2026-11-19', reason: '' }).success).toBe(false);
  });
});

const named = (name: string) => ({ personId: name, userId: null, name });

function step(id: string, stageIndex: number, state: TrailStep['state'], extra: Partial<TrailStep> = {}): TrailStep {
  return {
    id, round: 1, stageIndex, stageKey: `s${stageIndex}`, seat: 0, seatKind: 'seat', kind: 'approver', state, approver: named(id), activatedAt: '2026-11-10T12:00:00Z', dueOn: null, overdue: false, ...extra,
  };
}

function decision(id: string, stepId: string, extra: Partial<TrailDecision> = {}): TrailDecision {
  return {
    id, stepId, round: 1, outcome: 'approved', comment: null, actedAs: 'approver', actor: named(`actor-${id}`), onBehalfOf: null, revision: '1', caseVersion: 1, decidedAt: '2026-11-11T12:00:00Z', superseded: false, ...extra,
  };
}

const threeStages: RouteDefinition = {
  stages: [
    { key: 'manager', label: 'Manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' } },
    { key: 'committee', label: 'Committee', approvers: [{ kind: 'person', personId: 'a' }, { kind: 'person', personId: 'b' }, { kind: 'person', personId: 'c' }], quorum: { kind: 'n', count: 2 } },
    { key: 'payroll', label: 'Payroll', approvers: [{ kind: 'profile_holders', profile: 'payroll_analyst' }], quorum: { kind: 'any' }, requiredBy: 'br' },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

function caseOf(extra: Partial<CaseTrail>): CaseTrail {
  return {
    id: 'case', requestType: 'x', requestLabelKey: 'x', subject: { kind: 'x', id: 'x' }, requestLink: null, members: null, revision: '1', facts: {}, state: 'pending', round: 1, stageIndex: 1,
    blocked: false, route: threeStages, requester: { personId: null, name: null }, personsExcluded: false, openedAt: '2026-11-10T12:00:00Z', resolvedAt: null, expiresOn: null, version: 3,
    steps: [], decisions: [], viewer: { decide: null, withdraw: false, reassign: false }, ...extra,
  };
}

describe('the case as a stage track', () => {
  it('shows who acted for whom, the quorum, the overdue due date and the stage a pack requires', () => {
    const trail = caseOf({
      steps: [
        step('m', 0, 'approved'),
        step('a', 1, 'approved'),
        step('b', 1, 'pending', { dueOn: '2026-11-13', overdue: true }),
        step('c', 1, 'pending', { dueOn: '2026-11-13', overdue: true }),
        step('old', 1, 'superseded', { round: 0 }),
      ],
      decisions: [
        decision('d1', 'm', { actedAs: 'substitute', actor: named('Ana'), onBehalfOf: { personId: 'f', name: 'Fernanda' } }),
        decision('d2', 'a', { actor: named('Eduardo') }),
      ],
    });
    const stages = caseStages(trail, t, 'Someone');
    expect(stages.map(stage => [stage.id, stage.label, stage.state])).toEqual([['stage-0', 'Manager', 'done'], ['stage-1', 'Committee', 'current'], ['stage-2', 'Payroll', 'waiting']]);
    expect(stages[0]!.actors).toEqual([{ name: 'Ana', onBehalfOf: 'Fernanda', at: '2026-11-11T12:00:00Z' }]);
    expect(stages[1]).toMatchObject({ quorum: { needed: 2, of: 3 }, dueOn: '2026-11-13', overdue: true, actors: [{ name: 'Eduardo', onBehalfOf: null }] });
    expect(stages[1]!.steps.map(item => item.id)).toEqual(['a', 'b', 'c']);
    expect(stages[2]).toMatchObject({ quorum: null, lockedReason: 'huvela.approvals.track.locked {"pack":"BR"}' });
    expect(stages[0]!.quorum).toBeNull();
  });

  it('marks a blocked or returned stage, a skipped stage and where a closed case stopped', () => {
    expect(caseStages(caseOf({ blocked: true, steps: [step('m', 0, 'approved')] }), t, '?').map(stage => stage.state)).toEqual(['done', 'blocked', 'waiting']);
    expect(caseStages(caseOf({ state: 'returned', stageIndex: 0 }), t, '?').map(stage => stage.state)).toEqual(['returned', 'waiting', 'waiting']);
    expect(caseStages(caseOf({ stageIndex: 2 }), t, '?').map(stage => stage.state)).toEqual(['skipped', 'skipped', 'current']);
    const rejected = caseStages(caseOf({ state: 'rejected', stageIndex: null, steps: [step('m', 0, 'approved'), step('a', 1, 'rejected'), step('b', 1, 'not_needed')] }), t, '?');
    expect(rejected.map(stage => [stage.state, stage.stateLabel])).toEqual([['done', null], ['blocked', 'huvela.approvals.states.rejected'], ['skipped', 'huvela.approvals.track.not_reached']]);
    const withdrawn = caseStages(caseOf({ state: 'withdrawn', stageIndex: null, steps: [step('m', 0, 'withdrawn')] }), t, '?');
    expect(withdrawn[0]).toMatchObject({ state: 'blocked', stateLabel: 'huvela.approvals.states.withdrawn' });
    const approved = caseStages(caseOf({ state: 'approved', stageIndex: null, steps: [step('m', 0, 'approved'), step('a', 1, 'approved'), step('b', 1, 'approved')] }), t, '?');
    expect(approved.map(stage => [stage.state, stage.stateLabel])).toEqual([['done', null], ['done', null], ['skipped', null]]);
  });
});

describe('the segments of the cases page', () => {
  it('reads a list filter as a segment only when it is one', () => {
    expect(segmentOf('overdue')).toBe('overdue');
    expect(segmentOf('closed_this_month')).toBe('closed_this_month');
    expect(segmentOf('pending')).toBeNull();
    expect(segmentOf(null)).toBeNull();
  });

  it('offers every segment as a list filter, each with a tone and the ones asking for action with a pattern', () => {
    expect(CASE_SEGMENTS.every(segment => (CASE_FILTERS as readonly string[]).includes(segment))).toBe(true);
    expect(SEGMENT_LOOK.blocked.pattern).toBeDefined();
    expect(SEGMENT_LOOK.overdue.pattern).toBeDefined();
    expect(new Set(CASE_SEGMENTS.map(segment => SEGMENT_LOOK[segment].tone)).size).toBe(CASE_SEGMENTS.length);
  });
});
