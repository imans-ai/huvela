import { describe, expect, it } from 'vitest';
import { Id } from '../../ids';
import { LocalDate } from '../../time';
import { DESIGNATED_REVIEWER, constraintsProblem, durationProblem, effectiveConstraints, expiryWarningOn, normalisedConstraints, sameConstraints } from './constraints';

const day = (text: string) => LocalDate.parse(text);
const POLICY = Id.parse('00000000-0000-7000-8000-000000000001');
const OTHER = Id.parse('00000000-0000-7000-8000-000000000002');

describe('declared constraints', () => {
  it('a maximum duration is a whole number of months from 1 to 12', () => {
    expect(constraintsProblem({ maxDuration: { months: 12 } })).toBeNull();
    expect(constraintsProblem({ maxDuration: { months: 13 } })).toBe('max_duration_months');
    expect(constraintsProblem({ maxDuration: { months: 0 } })).toBe('max_duration_months');
    expect(constraintsProblem({ maxDuration: { months: 1.5 } })).toBe('max_duration_months');
    expect(constraintsProblem(null)).toBeNull();
  });

  it('constraints that ask nothing are none', () => {
    expect(normalisedConstraints({ excludeOwnLine: false })).toBeNull();
    expect(normalisedConstraints({})).toBeNull();
    expect(sameConstraints(null, { excludeOwnLine: false })).toBe(true);
    expect(sameConstraints(DESIGNATED_REVIEWER, { excludeOwnLine: true })).toBe(false);
  });
});

describe('the constraints one Grant carries', () => {
  it('a Designated Reviewer profile needs each Grant to name its confidentiality policy', () => {
    expect(effectiveConstraints(DESIGNATED_REVIEWER, null)).toEqual({ refused: 'acceptance_policy_required' });
    expect(effectiveConstraints(DESIGNATED_REVIEWER, { requiresAcceptance: { policy: POLICY } })).toEqual({
      constraints: { maxDuration: { months: 12 }, excludeOwnLine: true, requiresAcceptance: { policy: POLICY } },
    });
  });

  it('takes the stricter duration, either exclusion and the one policy named', () => {
    const merged = effectiveConstraints({ maxDuration: { months: 12 }, requiresAcceptance: { policy: POLICY } }, { maxDuration: { months: 6 }, excludeOwnLine: true });
    expect(merged).toEqual({ constraints: { maxDuration: { months: 6 }, excludeOwnLine: true, requiresAcceptance: { policy: POLICY } } });
    expect(effectiveConstraints({ requiresAcceptance: { policy: POLICY } }, { requiresAcceptance: { policy: OTHER } })).toEqual({ refused: 'acceptance_policy_conflict' });
    expect(effectiveConstraints(null, { maxDuration: { months: 13 } })).toEqual({ refused: 'max_duration_months' });
    expect(effectiveConstraints(null, null)).toEqual({ constraints: null });
  });
});

describe('the days of a constrained Grant', () => {
  const twelve = { maxDuration: { months: 12 } };

  it('a Grant longer than twelve months is refused, and one without an end', () => {
    expect(durationProblem(twelve, { from: day('2026-01-15'), until: day('2027-01-14') })).toBeNull();
    expect(durationProblem(twelve, { from: day('2026-01-15'), until: day('2027-01-15') })).toBe('grant_too_long');
    expect(durationProblem(twelve, { from: day('2026-01-15'), until: null })).toBe('max_duration_until_required');
    expect(durationProblem(null, { from: day('2026-01-15'), until: null })).toBeNull();
  });

  it('the expiry is warned thirty days before the end, never before the start', () => {
    expect(expiryWarningOn(twelve, { from: day('2026-01-15'), until: day('2026-12-31') })).toBe('2026-12-02');
    expect(expiryWarningOn(twelve, { from: day('2026-01-15'), until: day('2026-01-20') })).toBe('2026-01-15');
    expect(expiryWarningOn({ excludeOwnLine: true }, { from: day('2026-01-15'), until: day('2026-12-31') })).toBeNull();
  });
});
