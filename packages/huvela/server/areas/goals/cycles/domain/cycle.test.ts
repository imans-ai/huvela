import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { DEFAULT_SETTINGS, contains, cycleProblems, insideCycle, phaseOn } from './cycle';

const day = (text: string) => LocalDate.parse(text);

const Q4 = {
  code: 'q4-2026',
  name: 'Q4 2026',
  startsOn: day('2026-10-01'),
  endsOn: day('2026-12-31'),
  planLockOn: day('2026-10-15'),
  closingOpensOn: day('2026-12-15'),
  settings: DEFAULT_SETTINGS,
};

describe('a Goal Cycle', () => {
  it('reads its phase from the dates, and closed only from its state', () => {
    const open = { ...Q4, state: 'open' as const };
    expect(phaseOn(open, day('2026-09-20'))).toBe('planning');
    expect(phaseOn(open, day('2026-10-14'))).toBe('planning');
    expect(phaseOn(open, day('2026-10-15'))).toBe('execution');
    expect(phaseOn(open, day('2026-12-15'))).toBe('closing');
    expect(phaseOn(open, day('2027-02-01'))).toBe('closing');
    expect(phaseOn({ ...Q4, state: 'closed' }, day('2026-10-20'))).toBe('closed');
  });

  it('refuses dates out of order, a bad code and a grace period out of range', () => {
    expect(cycleProblems(Q4)).toEqual([]);
    expect(cycleProblems({ ...Q4, endsOn: day('2026-09-01') })).toEqual([{ field: 'endsOn', rule: 'cycle_ends_before_start' }]);
    expect(cycleProblems({ ...Q4, planLockOn: day('2027-01-02') }).map(item => item.rule)).toEqual(['plan_lock_outside_cycle', 'closing_before_lock']);
    expect(cycleProblems({ ...Q4, closingOpensOn: day('2026-10-10') })).toEqual([{ field: 'closingOpensOn', rule: 'closing_before_lock' }]);
    expect(cycleProblems({ ...Q4, code: 'Q4 2026', name: ' ' }).map(item => item.rule)).toEqual(['cycle_code', 'cycle_name']);
    expect(cycleProblems({ ...Q4, settings: { ...DEFAULT_SETTINGS, graceDays: 31 } })).toEqual([{ field: 'settings.graceDays', rule: 'grace_days' }]);
  });

  it('contains a child cycle and a goal only inside its dates', () => {
    const year = { startsOn: day('2026-01-01'), endsOn: day('2026-12-31') };
    expect(contains(year, Q4)).toBe(true);
    expect(contains(Q4, year)).toBe(false);
    expect(insideCycle(Q4, { startsOn: day('2026-10-01'), dueOn: day('2026-12-31') })).toBe(true);
    expect(insideCycle(Q4, { startsOn: day('2026-09-30'), dueOn: day('2026-12-31') })).toBe(false);
  });
});
