import { describe, expect, it } from 'vitest';
import type { Id } from '../../ids';
import { type FactType, type RequiredStage, type RouteDefinition, applicableStages, checkFacts, checkRoute, factsRead, matches } from './routes';

const FACTS: Record<string, FactType> = { amount: 'number', kind: 'code', destination: 'legal_entity', startsOn: 'date', reviewingManager: 'relationship' };
const hr = { kind: 'profile_holders', profile: 'hr_generalist' } as const;

const route: RouteDefinition = {
  stages: [
    { key: 'manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' } },
    { key: 'hr', approvers: [hr], quorum: { kind: 'any' }, conditions: [{ fact: 'amount', operator: 'gt', value: 1000 }] },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

describe('conditions over typed facts', () => {
  it('apply a stage only when its conditions hold', () => {
    expect(applicableStages(route, { facts: { amount: 500 }, pack: null }).map(item => item.stage.key)).toEqual(['manager']);
    expect(applicableStages(route, { facts: { amount: 1500 }, pack: null }).map(item => item.index)).toEqual([0, 1]);
  });

  it('use the closed operators', () => {
    const facts = { amount: 10, kind: 'lateral', startsOn: '2026-12-01' };
    expect(matches([{ fact: 'kind', operator: 'in', value: ['lateral', 'promotion'] }], facts)).toBe(true);
    expect(matches([{ fact: 'kind', operator: 'ne', value: 'lateral' }], facts)).toBe(false);
    expect(matches([{ fact: 'startsOn', operator: 'lt', value: '2027-01-01' }], facts)).toBe(true);
    expect(matches([{ fact: 'destination', operator: 'absent' }], facts)).toBe(true);
    expect(matches([{ fact: 'destination', operator: 'present' }], facts)).toBe(false);
    expect(matches([{ fact: 'amount', operator: 'gte', value: 10 }, { fact: 'amount', operator: 'lte', value: 9 }], facts)).toBe(false);
    expect(matches([{ fact: 'destination', operator: 'eq', value: 'x' }], facts)).toBe(false);
  });

  it('refuse facts a request type does not declare or of the wrong type', () => {
    expect(checkFacts({ amount: '12', colour: 'red', startsOn: '2026-12-01' }, FACTS).map(problem => problem.rule)).toEqual(['fact_type', 'unknown_fact']);
  });
});

describe('publishing a route', () => {
  it('accepts a well-formed route', () => {
    expect(checkRoute(route, { facts: FACTS, requiredStages: [] })).toEqual([]);
  });

  it('refuses an empty stage, an unknown fact, a scope that is not a Legal Entity fact and a quorum over the seats', () => {
    const problems = checkRoute({
      stages: [
        { key: 'a', approvers: [], quorum: { kind: 'all' } },
        { key: 'b', approvers: [{ ...hr, scopeFact: 'amount' }], quorum: { kind: 'n', count: 2 }, conditions: [{ fact: 'colour', operator: 'eq', value: 'red' }] },
      ],
      fallback: { kind: 'person', personId: '' as Id },
    }, { facts: FACTS, requiredStages: [] });
    expect(problems.map(problem => problem.rule)).toEqual(['empty_stage', 'scope_fact', 'quorum_count', 'unknown_fact', 'person_required']);
  });

  it('validates the stages a Country Pack requires: present, marked and unchanged', () => {
    const required: RequiredStage = {
      requestType: 'people.termination',
      pack: 'br',
      stage: { key: 'union', approvers: [{ kind: 'profile_holders', profile: 'hr_generalist' }], quorum: { kind: 'any' }, requiredBy: 'br' },
    };
    expect(checkRoute(route, { facts: FACTS, requiredStages: [required] }).map(problem => problem.rule)).toEqual(['required_stage_missing']);
    const kept = { ...route, stages: [...route.stages, required.stage] };
    expect(checkRoute(kept, { facts: FACTS, requiredStages: [required] })).toEqual([]);
    const changed = { ...route, stages: [...route.stages, { ...required.stage, quorum: { kind: 'all' } as const }] };
    expect(checkRoute(changed, { facts: FACTS, requiredStages: [required] }).map(problem => problem.rule)).toEqual(['required_stage_changed']);
    expect(applicableStages(kept, { facts: { amount: 1 }, pack: 'generic' }).map(item => item.stage.key)).toEqual(['manager']);
    expect(applicableStages(kept, { facts: { amount: 1 }, pack: 'br' }).map(item => item.stage.key)).toEqual(['manager', 'union']);
  });

  it('accepts the line manager of a relationship fact at levels 1 to 5, and refuses any other fact or level', () => {
    const ofFact = (fact: string, level: number): RouteDefinition => ({
      stages: [{ key: 'conclusion', approvers: [{ kind: 'line_manager_of_fact', fact, level }], quorum: { kind: 'all' } }],
      fallback: hr,
    });
    expect(checkRoute(ofFact('reviewingManager', 1), { facts: FACTS, requiredStages: [] })).toEqual([]);
    expect(checkRoute(ofFact('reviewingManager', 2), { facts: FACTS, requiredStages: [] })).toEqual([]);
    expect(checkRoute(ofFact('destination', 1), { facts: FACTS, requiredStages: [] })).toEqual([{ rule: 'relationship_fact', path: ['stages', 0, 'approvers', 0, 'fact'] }]);
    expect(checkRoute(ofFact('colour', 6), { facts: FACTS, requiredStages: [] }).map(problem => problem.rule)).toEqual(['manager_level', 'relationship_fact']);
  });

  it('reads the Unit Head of a unit fact on a date fact, and refuses facts of other types', () => {
    const head = (unitFact: string | null, onFact: string | null): RouteDefinition => ({
      stages: [{ key: 'receiving', approvers: [{ kind: 'unit_head', unitFact, onFact }], quorum: { kind: 'any' } }],
      fallback: hr,
    });
    const facts = { ...FACTS, destinationUnit: 'unit' as const };
    expect(checkRoute(head(null, null), { facts, requiredStages: [] })).toEqual([]);
    expect(checkRoute(head('destinationUnit', 'startsOn'), { facts, requiredStages: [] })).toEqual([]);
    expect(checkRoute(head('destination', 'amount'), { facts, requiredStages: [] })).toEqual([
      { rule: 'unit_fact', path: ['stages', 0, 'approvers', 0, 'unitFact'] },
      { rule: 'date_fact', path: ['stages', 0, 'approvers', 0, 'onFact'] },
    ]);
  });
});

describe('the facts approver rules read', () => {
  it('lists each relationship fact a seat, an escalation or the fallback reads, once', () => {
    const stages: RouteDefinition['stages'] = [
      { key: 'a', approvers: [{ kind: 'line_manager_of_fact', fact: 'reviewingManager', level: 1 }, hr], quorum: { kind: 'all' } },
      { key: 'b', approvers: [hr], quorum: { kind: 'any' }, escalation: { kind: 'line_manager_of_fact', fact: 'mentor', level: 2 } },
    ];
    expect(factsRead(stages, { kind: 'line_manager_of_fact', fact: 'reviewingManager', level: 2 })).toEqual(['reviewingManager', 'mentor']);
    expect(factsRead([], hr)).toEqual([]);
  });

  it('checks a relationship fact as an id', () => {
    expect(checkFacts({ reviewingManager: '' }, FACTS).map(problem => problem.rule)).toEqual(['fact_type']);
    expect(checkFacts({ reviewingManager: 7 }, FACTS).map(problem => problem.rule)).toEqual(['fact_type']);
    expect(checkFacts({ reviewingManager: null }, FACTS)).toEqual([]);
  });
});
