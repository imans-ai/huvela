import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { periodicDeadline } from './planning';

describe('periodic exam deadlines', () => {
  it('takes the shortest interval and clamps a calendar month end', () => {
    expect(periodicDeadline(LocalDate.parse('2026-08-31'), [12, 24, 6])).toBe('2027-02-28');
  });

  it('does not guess an interval without a rule', () => {
    expect(periodicDeadline(LocalDate.parse('2026-08-31'), [])).toBeNull();
  });
});
