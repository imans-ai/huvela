import { describe, expect, it } from 'vitest';
import type { Id } from '../../ids';
import { LocalDate } from '../../time';
import {
  type Candidate, type Exclusions, amendmentOf, decidable, eligible, exclusionOf, partitionBatch, planStage, stageOutcome, substituteCovers,
} from './cases';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}` as Id;
const person = (n: number): Candidate => ({ personId: id(n), userId: null });
const user = (name: string, n: number | null = null): Candidate => ({ personId: n === null ? null : id(n), userId: name });
const none: Exclusions = { userIds: [], personIds: [], declaredPersonIds: [] };
const requesterAna: Candidate = user('ana', 1);
const excludeAna: Exclusions = { userIds: ['ana'], personIds: [id(1)], declaredPersonIds: [] };

describe('stage activation and quorum', () => {
  it('needs every seat for all, one for any and n seats for n', () => {
    expect(stageOutcome({ kind: 'all' }, 2, [{ seat: 0, outcome: 'approved' }])).toBe('pending');
    expect(stageOutcome({ kind: 'all' }, 2, [{ seat: 0, outcome: 'approved' }, { seat: 1, outcome: 'approved' }])).toBe('approved');
    expect(stageOutcome({ kind: 'any' }, 3, [{ seat: 2, outcome: 'approved' }])).toBe('approved');
    expect(stageOutcome({ kind: 'n', count: 2 }, 3, [{ seat: 0, outcome: 'approved' }, { seat: 0, outcome: 'approved' }])).toBe('pending');
    expect(stageOutcome({ kind: 'n', count: 2 }, 3, [{ seat: 0, outcome: 'approved' }, { seat: 2, outcome: 'approved' }])).toBe('approved');
  });

  it('rejects or returns on one such decision, and never approves with no decision', () => {
    expect(stageOutcome({ kind: 'any' }, 2, [{ seat: 0, outcome: 'approved' }, { seat: 1, outcome: 'rejected' }])).toBe('rejected');
    expect(stageOutcome({ kind: 'all' }, 1, [{ seat: 0, outcome: 'returned' }])).toBe('returned');
    expect(stageOutcome({ kind: 'all' }, 0, [])).toBe('pending');
  });

  it('activates the seats when the quorum can be met, each candidate once', () => {
    const plan = planStage({
      quorum: { kind: 'n', count: 1 },
      seats: [[person(2), person(2)], []],
      fallback: [person(9)],
      exclusions: none,
      requester: null,
      soleAuthority: true,
      packRequired: false,
    });
    expect(plan).toEqual({ kind: 'seats', seats: [[person(2)], []] });
    expect(decidable({ kind: 'all' }, [1, 0])).toBe(false);
    expect(decidable({ kind: 'any' }, [])).toBe(false);
  });
});

describe('nobody decides their own request', () => {
  it('leaves out the requester and the subject, by Person or by Host User', () => {
    expect(eligible([user('ana'), person(1), person(2), user('bia', 3)], { userIds: ['ana'], personIds: [id(1), id(3)], declaredPersonIds: [] })).toEqual([person(2)]);
  });

  it('sends a stage whose only approver is the requester to the fallback holder', () => {
    const plan = planStage({ quorum: { kind: 'all' }, seats: [[requesterAna]], fallback: [person(9)], exclusions: excludeAna, requester: requesterAna, soleAuthority: true, packRequired: false });
    expect(plan).toEqual({ kind: 'fallback', candidates: [person(9)] });
  });

  it('records the sole-authority exception when the fallback holder is the requester alone', () => {
    const input = { quorum: { kind: 'all' } as const, seats: [[]], fallback: [requesterAna], exclusions: excludeAna, requester: requesterAna };
    expect(planStage({ ...input, soleAuthority: true, packRequired: false })).toEqual({ kind: 'sole_authority', candidate: requesterAna });
  });

  it('never applies the exception on a stage a Country Pack requires, nor for a request type without it: the stage blocks', () => {
    const input = { quorum: { kind: 'all' } as const, seats: [[]], fallback: [requesterAna], exclusions: excludeAna, requester: requesterAna };
    expect(planStage({ ...input, soleAuthority: true, packRequired: true })).toEqual({ kind: 'blocked' });
    expect(planStage({ ...input, soleAuthority: false, packRequired: false })).toEqual({ kind: 'blocked' });
  });

  it('blocks a stage nobody can decide: an empty stage never approves itself', () => {
    expect(planStage({ quorum: { kind: 'any' }, seats: [[]], fallback: [], exclusions: none, requester: null, soleAuthority: true, packRequired: false })).toEqual({ kind: 'blocked' });
  });
});

describe('Substitutes', () => {
  const substitute = {
    approverPersonId: id(2), substitutePersonId: id(5), from: LocalDate.parse('2026-11-10'), to: LocalDate.parse('2026-11-20'), requestTypes: ['time_off.request'], ended: false,
  };

  it('decide only inside their dated period and request types', () => {
    const ask = (on: string, requestType = 'time_off.request') => substituteCovers(substitute, { approverPersonId: id(2), requestType, on: LocalDate.parse(on) });
    expect(ask('2026-11-10')).toBe(true);
    expect(ask('2026-11-20')).toBe(true);
    expect(ask('2026-11-09')).toBe(false);
    expect(ask('2026-11-21')).toBe(false);
    expect(ask('2026-11-12', 'people.job_change')).toBe(false);
    expect(substituteCovers({ ...substitute, requestTypes: null }, { approverPersonId: id(2), requestType: 'people.job_change', on: LocalDate.parse('2026-11-12') })).toBe(true);
    expect(substituteCovers({ ...substitute, ended: true }, { approverPersonId: id(2), requestType: 'time_off.request', on: LocalDate.parse('2026-11-12') })).toBe(false);
    expect(substituteCovers(substitute, { approverPersonId: id(3), requestType: 'time_off.request', on: LocalDate.parse('2026-11-12') })).toBe(false);
  });
});

describe('batches', () => {
  it('opens one case when one holder covers every member', () => {
    expect(partitionBatch([
      { id: id(1), holders: new Set(['hr-a', 'hr-group']) },
      { id: id(2), holders: new Set(['hr-b', 'hr-group']) },
    ])).toEqual({ coverable: true, groups: [[id(1), id(2)]] });
  });

  it('answers not coverable with two groups for two Legal Entities with no common holder', () => {
    expect(partitionBatch([
      { id: id(1), holders: new Set(['hr-a']) },
      { id: id(2), holders: new Set(['hr-b']) },
      { id: id(3), holders: new Set(['hr-a']) },
    ])).toEqual({ coverable: false, groups: [[id(1), id(3)], [id(2)]] });
  });
});

describe('amendments', () => {
  const before = { revision: '1', facts: { amount: 100 }, members: [id(1), id(2), id(3)] };

  it('keeps the decisions when members are removed, and restarts the route when one is added', () => {
    expect(amendmentOf(before, { ...before, revision: '2', members: [id(1), id(3)] })).toBe('members_removed');
    expect(amendmentOf(before, { ...before, revision: '2', members: [id(1), id(2), id(3), id(4)] })).toBe('material');
    expect(amendmentOf(before, { ...before })).toBe('same');
  });

  it('restarts the route on a new revision or a changed fact', () => {
    const single = { revision: '1', facts: { amount: 100 }, members: null };
    expect(amendmentOf(single, { ...single, revision: '2' })).toBe('material');
    expect(amendmentOf(single, { ...single, facts: { amount: 200 } })).toBe('material');
    expect(amendmentOf(single, { ...single })).toBe('same');
  });

  it('restarts the route when who is excluded changes, in any order otherwise the same', () => {
    const single = { revision: '1', facts: { amount: 100 }, members: null, excludedPersons: [id(1), id(2)] };
    expect(amendmentOf(single, { ...single, excludedPersons: [id(2), id(1)] })).toBe('same');
    expect(amendmentOf(single, { ...single, excludedPersons: [id(1)] })).toBe('material');
    expect(amendmentOf({ ...single, excludedPersons: [] }, { revision: '1', facts: { amount: 100 }, members: null })).toBe('same');
    const batch = { revision: '1', facts: {}, members: [id(1), id(2)], excludedPersons: [] };
    expect(amendmentOf(batch, { ...batch, revision: '2', members: [id(1)], excludedPersons: [id(9)] })).toBe('material');
  });
});

describe('excluded persons', () => {
  const exclusions: Exclusions = { userIds: ['ana'], personIds: [id(1)], declaredPersonIds: [id(1), id(5)] };

  it('tells the own request apart from an exclusion the case declares', () => {
    expect(exclusionOf(user('ana'), exclusions)).toBe('own_request');
    expect(exclusionOf(person(1), exclusions)).toBe('own_request');
    expect(exclusionOf(person(5), exclusions)).toBe('excluded_person');
    expect(exclusionOf(user('bia', 5), exclusions)).toBe('excluded_person');
    expect(exclusionOf(person(6), exclusions)).toBeNull();
    expect(exclusionOf(user('bia'), exclusions)).toBeNull();
  });

  it('never seats an excluded person, and sends the stage to the fallback holder', () => {
    const plan = planStage({
      quorum: { kind: 'any' }, seats: [[person(5)]], fallback: [person(6)], exclusions, requester: requesterAna, soleAuthority: true, packRequired: false,
    });
    expect(plan).toEqual({ kind: 'fallback', candidates: [person(6)] });
  });
});
