import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../../kernel/ids';
import { LocalDate } from '../../../../../kernel/time';
import {
  type DocumentFact, type EffectiveRequirement, type OrganizationRequirement, type PackRequirement, type Predicate, type PredicateFacts, appliesTo,
  checkPredicates, checkTrigger, mergeRequirements, namesJob, predicateVerdict, renewalDue, requirementState,
} from './rules';

const day = (text: string) => LocalDate.parse(text);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}` as Id;

const facts: PredicateFacts = {
  kind: 'employee',
  category: 'regular',
  jobId: id(1),
  jobAttributes: { level: 'senior', shift: 3 },
  establishmentId: id(2),
  legalEntityId: id(3),
  entityCountry: 'PT',
  nationalities: ['BR'],
  arrangement: 'hybrid',
};

describe('predicates', () => {
  const cases: [Predicate, 'yes' | 'no'][] = [
    [{ kind: 'relationship_kind', values: ['employee'] }, 'yes'],
    [{ kind: 'relationship_kind', values: ['intern'] }, 'no'],
    [{ kind: 'worker_category', values: ['regular'] }, 'yes'],
    [{ kind: 'worker_category', values: ['apprentice'] }, 'no'],
    [{ kind: 'job', values: [id(1)] }, 'yes'],
    [{ kind: 'job', values: [id(9)] }, 'no'],
    [{ kind: 'job_attribute', attribute: 'level', values: ['senior'] }, 'yes'],
    [{ kind: 'job_attribute', attribute: 'shift', values: ['3'] }, 'yes'],
    [{ kind: 'job_attribute', attribute: 'missing', values: ['x'] }, 'no'],
    [{ kind: 'establishment', values: [id(2)] }, 'yes'],
    [{ kind: 'establishment', values: [id(9)] }, 'no'],
    [{ kind: 'legal_entity', values: [id(3)] }, 'yes'],
    [{ kind: 'legal_entity', values: [id(9)] }, 'no'],
    [{ kind: 'foreign_national' }, 'yes'],
    [{ kind: 'work_arrangement', values: ['hybrid', 'remote'] }, 'yes'],
    [{ kind: 'work_arrangement', values: ['on_site'] }, 'no'],
  ];
  it.each(cases)('%j holds: %s', (predicate, verdict) => {
    expect(predicateVerdict(predicate, facts)).toBe(verdict);
  });

  it('reads a national of the entity\'s country as not foreign', () => {
    expect(predicateVerdict({ kind: 'foreign_national' }, { ...facts, nationalities: ['PT', 'BR'] })).toBe('no');
  });

  it('counts a predicate over an unknown fact as applying and names it', () => {
    const unknown = { ...facts, category: null, nationalities: null, jobAttributes: null };
    expect(appliesTo([{ kind: 'worker_category', values: ['regular'] }, { kind: 'foreign_national' }, { kind: 'relationship_kind', values: ['employee'] }], unknown))
      .toEqual({ applies: true, unknown: ['worker_category', 'foreign_national'] });
    expect(appliesTo([{ kind: 'foreign_national' }, { kind: 'relationship_kind', values: ['intern'] }], unknown)).toEqual({ applies: false, unknown: [] });
    expect(appliesTo([], facts)).toEqual({ applies: true, unknown: [] });
  });

  it('refuses kinds outside the closed list, repeats, empty values and bad attributes', () => {
    expect(checkPredicates([{ kind: 'relationship_kind', values: ['employee'] }])).toEqual([]);
    expect(checkPredicates([{ kind: 'expression', values: ['1 = 1'] } as unknown as Predicate])).toEqual([{ rule: 'predicate_kind', path: ['predicates', 0, 'kind'] }]);
    expect(checkPredicates([{ kind: 'job', values: [] }])).toEqual([{ rule: 'predicate_values_required', path: ['predicates', 0, 'values'] }]);
    expect(checkPredicates([{ kind: 'foreign_national' }, { kind: 'foreign_national' }])).toEqual([{ rule: 'predicate_repeated', path: ['predicates', 1, 'kind'] }]);
    expect(checkPredicates([{ kind: 'job_attribute', attribute: 'Level!', values: ['x'] }])).toEqual([{ rule: 'predicate_attribute', path: ['predicates', 0, 'attribute'] }]);
  });

  it('tells whether a requirement names the Job', () => {
    expect(namesJob([{ kind: 'job', values: [id(1)] }], id(1))).toBe(true);
    expect(namesJob([{ kind: 'relationship_kind', values: ['employee'] }], id(1))).toBe(false);
    expect(namesJob([{ kind: 'job', values: [id(1)] }], null)).toBe(false);
  });
});

describe('triggers', () => {
  it('accepts each kind within its bounds and refuses the rest', () => {
    expect(checkTrigger({ kind: 'at_confirmation' })).toEqual([]);
    expect(checkTrigger({ kind: 'before_start', days: 5 })).toEqual([]);
    expect(checkTrigger({ kind: 'before_start', days: -1 })).toEqual([{ rule: 'trigger_days', path: ['trigger', 'days'] }]);
    expect(checkTrigger({ kind: 'every_months', months: 12 })).toEqual([]);
    expect(checkTrigger({ kind: 'every_months', months: 0 })).toEqual([{ rule: 'trigger_months', path: ['trigger', 'months'] }]);
    expect(checkTrigger({ kind: 'before_expiry', days: 400 })).toEqual([{ rule: 'trigger_days', path: ['trigger', 'days'] }]);
    expect(checkTrigger({ kind: 'weekly' } as never)).toEqual([{ rule: 'trigger_kind', path: ['trigger', 'kind'] }]);
  });

  it('renews before the expiry, every n months after the issue, whichever is first', () => {
    const doc = { issuedOn: day('2026-01-10'), expiresOn: day('2026-12-31') };
    expect(renewalDue({ trigger: { kind: 'before_expiry', days: 20 } }, { tracksExpiry: true, expiryLeadDays: 60 }, doc)).toBe('2026-12-11');
    expect(renewalDue({ trigger: { kind: 'at_confirmation' } }, { tracksExpiry: true, expiryLeadDays: 60 }, doc)).toBe('2026-11-01');
    expect(renewalDue({ trigger: { kind: 'every_months', months: 6 } }, { tracksExpiry: true, expiryLeadDays: null }, doc)).toBe('2026-06-10');
    expect(renewalDue({ trigger: { kind: 'at_confirmation' } }, { tracksExpiry: false, expiryLeadDays: null }, doc)).toBeNull();
  });
});

describe('merging the pack\'s and the Organization\'s requirements', () => {
  const pack: PackRequirement[] = [
    { key: 'identity_document', type: 'identity_document', predicates: [], trigger: { kind: 'at_confirmation' }, severity: 'warn', dueDays: 10 },
    { key: 'employment_contract', type: 'employment_contract', predicates: [], trigger: { kind: 'at_confirmation' }, severity: 'warn', dueDays: 5 },
  ];
  const row = (over: Partial<OrganizationRequirement>): OrganizationRequirement => ({
    id: id(10),
    source: 'organization',
    packKey: null,
    type: 'education_certificate',
    predicates: [],
    trigger: { kind: 'at_confirmation' },
    severity: 'block',
    dueDays: 10,
    justification: null,
    heldOutsideReason: null,
    active: true,
    version: 1,
    ...over,
  });

  it('keeps every pack requirement, adds the active own ones, and marks one held outside with its reason', () => {
    const merged = mergeRequirements({ code: 'generic', requirements: pack }, [
      row({}),
      row({ id: id(11), active: false }),
      row({ id: id(12), source: 'pack', packKey: 'employment_contract', type: 'employment_contract', heldOutsideReason: 'Paper archive' }),
      row({ id: id(13), source: 'pack', packKey: 'gone', heldOutsideReason: 'Old' }),
    ]);
    expect(merged.map(item => [item.key, item.heldOutside?.reason ?? null])).toEqual([
      ['pack:generic:identity_document', null],
      ['pack:generic:employment_contract', 'Paper archive'],
      [`organization:${id(10)}`, null],
    ]);
  });

  it('a mark with no reason leaves the pack requirement in Huvela', () => {
    const merged = mergeRequirements({ code: 'generic', requirements: pack }, [row({ source: 'pack', packKey: 'identity_document', heldOutsideReason: '  ' })]);
    expect(merged[0]?.heldOutside).toBeNull();
    expect(merged).toHaveLength(2);
  });
});

describe('the state of a requirement', () => {
  const requirement: EffectiveRequirement = {
    key: 'pack:generic:identity_document',
    rowId: null,
    rowVersion: null,
    source: 'pack',
    pack: 'generic',
    packKey: 'identity_document',
    type: 'identity_document',
    predicates: [],
    trigger: { kind: 'at_confirmation' },
    severity: 'warn',
    dueDays: 10,
    justification: null,
    heldOutside: null,
  };
  const policy = { subject: 'person' as const, tracksExpiry: true, expiryLeadDays: 30 };
  const context = { relationshipId: id(20), today: day('2026-11-14') };
  const document = (over: Partial<DocumentFact>): DocumentFact => ({
    id: id(30),
    type: 'identity_document',
    relationshipId: null,
    issued: true,
    issuedOn: day('2025-01-02'),
    pendingReview: false,
    expiresOn: day('2030-01-01'),
    ...over,
  });

  it('is missing with nothing, unverified with a draft waiting, satisfied when in force', () => {
    expect(requirementState(requirement, policy, [], context).state).toBe('missing');
    expect(requirementState(requirement, policy, [document({ issued: false, issuedOn: null, pendingReview: true })], context).state).toBe('unverified');
    expect(requirementState(requirement, policy, [document({})], context)).toEqual({ state: 'satisfied', documentId: id(30), renewOn: '2030-01-01' });
  });

  it('is expiring inside the lead time and invalid once expired; the newest issued decides', () => {
    expect(requirementState(requirement, policy, [document({ expiresOn: day('2026-12-01') })], context).state).toBe('expiring');
    expect(requirementState(requirement, policy, [document({ expiresOn: day('2026-11-13') })], context).state).toBe('invalid');
    const older = document({ id: id(31), issuedOn: day('2020-01-01'), expiresOn: day('2021-01-01') });
    expect(requirementState(requirement, policy, [older, document({})], context).documentId).toBe(id(30));
  });

  it('is invalid when older than an every-n-months renewal', () => {
    const every = { ...requirement, trigger: { kind: 'every_months' as const, months: 12 } };
    expect(requirementState(every, { ...policy, tracksExpiry: false }, [document({ issuedOn: day('2025-06-01') })], context).state).toBe('invalid');
  });

  it('is held outside whatever is stored, and counts only this relationship\'s Documents for a relationship subject', () => {
    expect(requirementState({ ...requirement, heldOutside: { reason: 'Paper' } }, policy, [], context).state).toBe('held_outside');
    const relationshipPolicy = { ...policy, subject: 'relationship' as const };
    expect(requirementState(requirement, relationshipPolicy, [document({ relationshipId: id(99) })], context).state).toBe('missing');
    expect(requirementState(requirement, relationshipPolicy, [document({ relationshipId: id(20) })], context).state).toBe('satisfied');
  });
});
