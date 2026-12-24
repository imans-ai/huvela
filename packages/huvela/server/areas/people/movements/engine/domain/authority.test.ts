import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../../kernel/ids';
import { LocalDate } from '../../../../../kernel/time';
import { type AuthorityFinding, type AuthorizedPayload, authorityRefusal, canonicalPayload, coveredPayload, coversEffectiveDate, payloadIssue, releaseRefusal } from './authority';

const relationshipId = '0190a3c2-0000-7000-8000-000000000001' as Id;
const other = '0190a3c2-0000-7000-8000-000000000002' as Id;

const promotion: AuthorizedPayload = {
  relationshipId,
  type: 'job_change',
  effectiveDate: LocalDate.parse('2027-03-01'),
  reasonCode: 'promotion',
  changes: {
    assignment: { unitId: 'u-1', jobId: 'j-senior', positionId: null },
    base_pay: { amount: '7200.00', currency: 'BRL', basis: 'monthly' },
    pay_placement: { structureId: 's-1', grade: 'G7', step: 2 },
  },
};

const dismissal: AuthorizedPayload = {
  relationshipId,
  type: 'termination',
  effectiveDate: LocalDate.parse('2027-02-01'),
  reasonCode: 'dismissal_without_cause',
  changes: { status: { status: 'ended' } },
  termination: { modality: 'dismissal', noticeRegime: 'in_lieu' },
};

describe('the payload a pay or job change\'s authority covers', () => {
  it('covers the Job, the pay, the placement and the effective date', () => {
    const base = canonicalPayload(promotion);
    const changed = (changes: Readonly<Record<string, unknown>>) => canonicalPayload({ ...promotion, changes: { ...promotion.changes, ...changes } });
    expect(changed({ assignment: { unitId: 'u-1', jobId: 'j-lead', positionId: null } })).not.toBe(base);
    expect(changed({ base_pay: { amount: '7300.00', currency: 'BRL', basis: 'monthly' } })).not.toBe(base);
    expect(changed({ pay_placement: { structureId: 's-1', grade: 'G7', step: 3 } })).not.toBe(base);
    expect(canonicalPayload({ ...promotion, effectiveDate: LocalDate.parse('2027-04-01') })).not.toBe(base);
    expect(canonicalPayload({ ...promotion, relationshipId: other })).not.toBe(base);
    expect(canonicalPayload({ ...promotion, type: 'pay_change' })).not.toBe(base);
    expect(canonicalPayload({ ...promotion, reasonCode: 'merit' })).not.toBe(base);
  });

  it('does not depend on the order of keys, on absent members or on blanks around the reason', () => {
    const reordered: AuthorizedPayload = {
      changes: {
        pay_placement: { step: 2, grade: 'G7', structureId: 's-1' },
        base_pay: { basis: 'monthly', currency: 'BRL', amount: '7200.00' },
        assignment: { positionId: null, jobId: 'j-senior', unitId: 'u-1' },
      },
      reasonCode: ' promotion ',
      effectiveDate: LocalDate.parse('2027-03-01'),
      type: 'job_change',
      relationshipId,
      termination: undefined,
    };
    expect(canonicalPayload(reordered)).toBe(canonicalPayload(promotion));
    expect(canonicalPayload({ ...promotion, reasonCode: null })).toBe(canonicalPayload({ ...promotion, reasonCode: '' }));
  });

  it('tells a missing group from a group with nothing in it', () => {
    expect(canonicalPayload({ ...promotion, changes: { ...promotion.changes, reporting_line: null } })).not.toBe(canonicalPayload(promotion));
  });
});

describe('the payload a termination\'s authority covers', () => {
  it('covers the approved invariants and the reason', () => {
    const base = canonicalPayload(dismissal);
    expect(canonicalPayload({ ...dismissal, termination: { modality: 'dismissal_for_cause', noticeRegime: 'in_lieu' } })).not.toBe(base);
    expect(canonicalPayload({ ...dismissal, termination: { modality: 'dismissal', noticeRegime: 'worked' } })).not.toBe(base);
    expect(canonicalPayload({ ...dismissal, reasonCode: 'other_reason' })).not.toBe(base);
    expect(canonicalPayload({ ...dismissal, relationshipId: other })).not.toBe(base);
  });

  it('does not cover the dates, which the pack derives at the Communication, nor the status the type writes', () => {
    const base = canonicalPayload(dismissal);
    expect(canonicalPayload({ ...dismissal, effectiveDate: LocalDate.parse('2027-02-20') })).toBe(base);
    expect(canonicalPayload({ ...dismissal, changes: {} })).toBe(base);
    expect(coversEffectiveDate('termination')).toBe(false);
    expect(coversEffectiveDate('pay_change')).toBe(true);
    expect(coveredPayload(dismissal)).toEqual({ relationshipId, type: 'termination', reasonCode: 'dismissal_without_cause', modality: 'dismissal', noticeRegime: 'in_lieu' });
  });
});

describe('what may be authorised at all', () => {
  it('refuses a hire, a termination without its reason or invariants, and invariants on any other type', () => {
    expect(payloadIssue(promotion)).toBeNull();
    expect(payloadIssue(dismissal)).toBeNull();
    expect(payloadIssue({ ...promotion, type: 'hire' })).toBe('type_not_authorizable');
    expect(payloadIssue({ ...dismissal, reasonCode: null })).toBe('reason_required');
    expect(payloadIssue({ ...dismissal, termination: null })).toBe('termination_invariants_required');
    expect(payloadIssue({ ...dismissal, termination: { modality: 'firing' as never, noticeRegime: 'in_lieu' } })).toBe('unknown_modality');
    expect(payloadIssue({ ...dismissal, termination: { modality: 'dismissal', noticeRegime: 'later' as never } })).toBe('unknown_notice_regime');
    expect(payloadIssue({ ...promotion, termination: dismissal.termination })).toBe('invariants_only_for_termination');
  });
});

describe('an authority\'s verdict', () => {
  const hash = 'sha256:abc';
  const finding: AuthorityFinding = { resolved: true, revision: 'r1', relationshipId, types: ['job_change', 'pay_change'], payloadHash: hash };
  const refusal = (changes: Partial<AuthorityFinding> | null, extra: { used?: boolean; payloadHash?: string } = {}) =>
    authorityRefusal({ finding: changes === null ? null : { ...finding, ...changes }, payload: promotion, payloadHash: extra.payloadHash ?? hash, used: extra.used ?? false });

  it('authorises a resolved, unused record about the same relationship that lists the type and covers exactly this payload', () => {
    expect(refusal({})).toBeNull();
  });

  it('names the first thing that fails', () => {
    expect(refusal(null)).toBe('authority_not_found');
    expect(refusal({ relationshipId: other })).toBe('authority_other_subject');
    expect(refusal({ types: ['pay_change'] })).toBe('authority_type_not_covered');
    expect(refusal({ resolved: false })).toBe('authority_not_resolved');
    expect(refusal({}, { used: true })).toBe('authority_used');
    expect(refusal({}, { payloadHash: 'sha256:other' })).toBe('authority_payload_differs');
  });

  it('releases an unused or releasing authority, again an applied one, and nothing else', () => {
    expect(releaseRefusal('authorized')).toBeNull();
    expect(releaseRefusal('releasing')).toBeNull();
    expect(releaseRefusal('applied')).toBeNull();
    expect(releaseRefusal('withdrawn')).toBe('authority_withdrawn');
    expect(releaseRefusal('expired')).toBe('authority_expired');
    expect(releaseRefusal('stale')).toBe('authority_stale');
    expect(releaseRefusal('requested')).toBe('authority_requested');
  });
});
