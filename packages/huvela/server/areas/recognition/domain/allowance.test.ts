import { describe, expect, it } from 'vitest';
import type { Id } from '../../../kernel/ids';
import { Instant } from '../../../kernel/time';
import { allowanceProblem, monthOf } from './allowance';

const ana = 'a0000000-0000-7000-8000-000000000001' as Id;
const bia = 'a0000000-0000-7000-8000-000000000002' as Id;
const caio = 'a0000000-0000-7000-8000-000000000003' as Id;

describe('the allowance counters', () => {
  it('count every Recognition the author gave in the calendar month, private ones included', () => {
    expect(allowanceProblem({ givenThisMonth: [], allowance: 1, recipients: [ana] })).toBeNull();
    expect(allowanceProblem({ givenThisMonth: [[bia]], allowance: 1, recipients: [ana] })).toEqual({ rule: 'allowance_reached', allowance: 1 });
    const nine = Array.from({ length: 9 }, () => [caio]);
    expect(allowanceProblem({ givenThisMonth: nine, allowance: 10, recipients: [ana] })).toBeNull();
    expect(allowanceProblem({ givenThisMonth: [...nine, [bia]], allowance: 10, recipients: [ana] })).toMatchObject({ rule: 'allowance_reached' });
  });

  it('allow at most two to the same person in a month, counting Recognitions to several people', () => {
    expect(allowanceProblem({ givenThisMonth: [[ana]], allowance: 10, recipients: [ana] })).toBeNull();
    expect(allowanceProblem({ givenThisMonth: [[ana], [ana, bia]], allowance: 10, recipients: [caio, ana] })).toEqual({ rule: 'same_person_cap', personId: ana });
    expect(allowanceProblem({ givenThisMonth: [[ana], [ana, bia]], allowance: 10, recipients: [bia] })).toBeNull();
  });

  it('read the month in UTC, from its first instant to the first of the next', () => {
    expect(monthOf(Instant.parse('2026-11-30T23:59:59.000Z'))).toEqual({ from: '2026-11-01T00:00:00.000Z', until: '2026-12-01T00:00:00.000Z' });
    expect(monthOf(Instant.parse('2026-12-01T00:00:00.000Z')).from).toBe('2026-12-01T00:00:00.000Z');
  });
});
