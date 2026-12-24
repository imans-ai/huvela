import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../../kernel/ids';
import { LocalDate } from '../../../../../kernel/time';
import { type CandidateManager, type ReferenceRecord, allocationOrDefault, lastDayOf, referenceIssue, reportingLineIssues, usedAfter } from './placement';

const day = (text: string) => LocalDate.parse(text);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}` as Id;
const ENTITY = id(1);
const OTHER = id(2);
const valid = (extra: Partial<ReferenceRecord> = {}): ReferenceRecord => ({ standing: 'valid', legalEntityId: null, ...extra });

describe('referenceIssue', () => {
  it('accepts an unrestricted record or one of the relationship\'s Legal Entity, valid over the row', () => {
    expect(referenceIssue('unit', { first: valid(), last: valid(), legalEntityId: ENTITY })).toBeNull();
    expect(referenceIssue('cost_centre', { first: valid({ legalEntityId: ENTITY }), last: undefined, legalEntityId: ENTITY })).toBeNull();
  });

  it('refuses a Cost Centre or a unit of another Legal Entity', () => {
    expect(referenceIssue('cost_centre', { first: valid({ legalEntityId: OTHER }), last: valid({ legalEntityId: OTHER }), legalEntityId: ENTITY })).toBe('other_legal_entity');
    expect(referenceIssue('unit', { first: valid({ legalEntityId: OTHER }), last: undefined, legalEntityId: ENTITY })).toBe('other_legal_entity');
  });

  it('refuses a record that is missing, not open yet or closed on the first day, and one that ends during the row', () => {
    expect(referenceIssue('job', { first: undefined, last: undefined, legalEntityId: ENTITY })).toBe('unknown');
    expect(referenceIssue('job', { first: { standing: 'missing', legalEntityId: null }, last: undefined, legalEntityId: ENTITY })).toBe('unknown');
    expect(referenceIssue('unit', { first: { standing: 'not_yet', legalEntityId: null }, last: valid(), legalEntityId: ENTITY })).toBe('not_valid');
    expect(referenceIssue('unit', { first: { standing: 'ended', legalEntityId: null }, last: undefined, legalEntityId: ENTITY })).toBe('not_valid');
    expect(referenceIssue('unit', { first: valid(), last: { standing: 'ended', legalEntityId: null }, legalEntityId: ENTITY })).toBe('ends_during');
  });

  it('restricts a Function to Jobs usable as one', () => {
    expect(referenceIssue('function', { first: valid({ usableAsFunction: false }), last: undefined, legalEntityId: ENTITY })).toBe('not_usable_as_function');
    expect(referenceIssue('function', { first: valid(), last: undefined, legalEntityId: ENTITY })).toBe('not_usable_as_function');
    expect(referenceIssue('function', { first: valid({ usableAsFunction: true }), last: undefined, legalEntityId: ENTITY })).toBeNull();
    expect(referenceIssue('job', { first: valid({ usableAsFunction: false }), last: undefined, legalEntityId: ENTITY })).toBeNull();
  });
});

describe('allocationOrDefault', () => {
  it('keeps proposed shares as they are, trimmed', () => {
    expect(allocationOrDefault([{ costCentreId: id(3), share: ' 0.6' }, { costCentreId: id(4), share: '0.4' }], id(9))).toEqual({
      shares: [{ costCentreId: id(3), share: '0.6' }, { costCentreId: id(4), share: '0.4' }],
      copied: false,
    });
  });

  it('copies the unit\'s default Cost Centre at 100% when the Movement omits the allocation', () => {
    expect(allocationOrDefault(null, id(9))).toEqual({ shares: [{ costCentreId: id(9), share: '1' }], copied: true });
    expect(allocationOrDefault([], id(9))).toEqual({ shares: [{ costCentreId: id(9), share: '1' }], copied: true });
  });

  it('has nothing to copy from a unit without a default', () => {
    expect(allocationOrDefault(undefined, null)).toEqual({ issue: 'no_default' });
  });
});

describe('usedAfter', () => {
  it('counts a row whose interval reaches the date', () => {
    expect(usedAfter({ from: day('2026-01-01'), to: null, relationshipEnd: null }, day('2026-06-01'))).toBe(true);
    expect(usedAfter({ from: day('2027-01-01'), to: null, relationshipEnd: null }, day('2026-06-01'))).toBe(true);
    expect(usedAfter({ from: day('2026-01-01'), to: day('2026-06-02'), relationshipEnd: null }, day('2026-06-01'))).toBe(true);
  });

  it('ignores a row that ended before the date, and one whose relationship ended before it', () => {
    expect(usedAfter({ from: day('2026-01-01'), to: day('2026-06-01'), relationshipEnd: null }, day('2026-06-01'))).toBe(false);
    expect(usedAfter({ from: day('2026-01-01'), to: null, relationshipEnd: day('2026-05-31') }, day('2026-06-01'))).toBe(false);
    expect(usedAfter({ from: day('2026-01-01'), to: null, relationshipEnd: day('2026-06-01') }, day('2026-06-01'))).toBe(true);
    expect(usedAfter({ from: day('2026-07-01'), to: null, relationshipEnd: day('2026-06-30') }, day('2026-01-01'))).toBe(false);
  });
});

describe('lastDayOf', () => {
  it('ends a row the day before the next one or on the relationship\'s last day, whichever comes first', () => {
    expect(lastDayOf({ from: day('2026-01-01'), nextFrom: null, relationshipEnd: null })).toBeNull();
    expect(lastDayOf({ from: day('2026-01-01'), nextFrom: day('2026-03-01'), relationshipEnd: null })).toBe('2026-02-28');
    expect(lastDayOf({ from: day('2026-01-01'), nextFrom: day('2026-03-01'), relationshipEnd: day('2026-02-10') })).toBe('2026-02-10');
  });
});

describe('reportingLineIssues', () => {
  const self = { id: id(10), personId: id(20) };
  const manager: CandidateManager = { id: id(11), personId: id(21), mayManage: true, inForce: true };
  const candidates = new Map<Id, CandidateManager>([
    [manager.id, manager],
    [id(12), { id: id(12), personId: id(22), mayManage: false, inForce: true }],
    [id(13), { id: id(13), personId: id(20), mayManage: true, inForce: true }],
    [id(14), { id: id(14), personId: id(24), mayManage: true, inForce: false }],
  ]);
  const issues = (input: { mode: string; managerRelationshipId?: Id | null; dottedLineIds?: readonly Id[] }) =>
    reportingLineIssues({ mode: input.mode, managerRelationshipId: input.managerRelationshipId ?? null, dottedLineIds: input.dottedLineIds ?? [], self, candidates }).map(item => item.issue);

  it('accepts the head of the unit with no named manager, and an explicit manager who may manage', () => {
    expect(issues({ mode: 'unit_head' })).toEqual([]);
    expect(issues({ mode: 'explicit', managerRelationshipId: manager.id, dottedLineIds: [id(12)] })).toEqual([]);
  });

  it('needs a manager in explicit mode and none in unit_head mode', () => {
    expect(issues({ mode: 'explicit' })).toEqual(['manager_required']);
    expect(issues({ mode: 'unit_head', managerRelationshipId: manager.id })).toEqual(['manager_not_allowed']);
    expect(issues({ mode: 'matrix' })).toEqual(['mode_unknown']);
  });

  it('refuses a manager who may not manage, is not in force, is unknown, or is the Person themselves under any relationship', () => {
    expect(issues({ mode: 'explicit', managerRelationshipId: id(12) })).toEqual(['manager_may_not_manage']);
    expect(issues({ mode: 'explicit', managerRelationshipId: id(14) })).toEqual(['manager_not_in_force']);
    expect(issues({ mode: 'explicit', managerRelationshipId: id(99) })).toEqual(['manager_unknown']);
    expect(issues({ mode: 'explicit', managerRelationshipId: self.id })).toEqual(['manager_is_self']);
    expect(issues({ mode: 'explicit', managerRelationshipId: id(13) })).toEqual(['manager_is_self']);
  });

  it('lists a Dotted-line Manager once, never the Person, and only one that exists', () => {
    expect(issues({ mode: 'unit_head', dottedLineIds: [manager.id, manager.id] })).toEqual(['dotted_line_repeated']);
    expect(issues({ mode: 'unit_head', dottedLineIds: [id(13)] })).toEqual(['dotted_line_is_self']);
    expect(issues({ mode: 'unit_head', dottedLineIds: [id(98)] })).toEqual(['dotted_line_unknown']);
  });
});
