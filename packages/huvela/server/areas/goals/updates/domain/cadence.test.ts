import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { type CadenceInput, currentSlot, fullyAway, isStale, lapsedSlots, slotOf, slotsOf } from './cadence';

const day = (text: string) => LocalDate.parse(text);

const input = (overrides: Partial<CadenceInput> = {}): CadenceInput => ({
  cadence: 'biweekly',
  graceDays: 3,
  anchor: day('2026-10-01'),
  from: day('2026-10-05'),
  until: day('2026-12-31'),
  today: day('2026-11-14'),
  ...overrides,
});

describe('slots', () => {
  it('start on Monday for weekly, on the Monday of the cycle\'s first week every two weeks for biweekly, on the 1st for monthly', () => {
    expect(slotOf('weekly', day('2026-10-01'), day('2026-11-14'))).toEqual({ start: '2026-11-09', end: '2026-11-15' });
    expect(slotOf('biweekly', day('2026-10-01'), day('2026-11-14'))).toEqual({ start: '2026-11-09', end: '2026-11-22' });
    expect(slotOf('biweekly', day('2026-10-01'), day('2026-11-23'))).toEqual({ start: '2026-11-23', end: '2026-12-06' });
    expect(slotOf('monthly', day('2026-10-01'), day('2026-11-14'))).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(slotOf('none', day('2026-10-01'), day('2026-11-14'))).toBeNull();
  });

  it('run from the slot the goal starts in to its last day, the last one cut there', () => {
    const slots = slotsOf(input({ cadence: 'monthly', from: day('2026-10-20'), until: day('2026-12-15') }));
    expect(slots).toEqual([
      { start: '2026-10-01', end: '2026-10-31' },
      { start: '2026-11-01', end: '2026-11-30' },
      { start: '2026-12-01', end: '2026-12-15' },
    ]);
    expect(currentSlot(input({ cadence: 'monthly', until: day('2026-12-15') }))).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(currentSlot(input({ today: day('2027-01-02') }))).toBeNull();
  });
});

describe('Stale', () => {
  it('holds once the last expected slot and the grace period passed with no status declared from its start', () => {
    const lapsed = (today: string) => lapsedSlots(input({ today: day(today) }));
    expect(lapsed('2026-11-11').map(slot => slot.start)).toEqual(['2026-09-28', '2026-10-12']);
    expect(lapsed('2026-11-12').map(slot => slot.start)).toEqual(['2026-09-28', '2026-10-12', '2026-10-26']);
    const never = () => false;
    expect(isStale(lapsed('2026-11-11'), [day('2026-10-13')], never)).toBe(false);
    expect(isStale(lapsed('2026-11-12'), [day('2026-10-13')], never)).toBe(true);
    // An update in a later slot answers for the earlier one.
    expect(isStale(lapsed('2026-11-12'), [day('2026-11-10')], never)).toBe(false);
    expect(isStale([], [], never)).toBe(false);
  });

  it('skips the slots the owner was away for, all of them', () => {
    const lapsed = lapsedSlots(input({ today: day('2026-11-12') }));
    const away = (slot: { start: LocalDate }) => slot.start === '2026-10-26';
    expect(isStale(lapsed, [day('2026-10-13')], away)).toBe(false);
    expect(isStale(lapsed, [], away)).toBe(true);
  });

  it('counts a slot as away only when the absences cover every day of it, joined end to end', () => {
    const slot = { start: day('2026-10-26'), end: day('2026-11-08') };
    expect(fullyAway(slot, [{ from: day('2026-10-20'), to: day('2026-11-08') }])).toBe(true);
    expect(fullyAway(slot, [{ from: day('2026-10-26'), to: day('2026-11-01') }, { from: day('2026-11-02'), to: day('2026-11-10') }])).toBe(true);
    expect(fullyAway(slot, [{ from: day('2026-10-26'), to: day('2026-11-01') }, { from: day('2026-11-03'), to: day('2026-11-10') }])).toBe(false);
    expect(fullyAway(slot, [{ from: day('2026-10-27'), to: null }])).toBe(false);
    expect(fullyAway(slot, [{ from: day('2026-10-01'), to: null }])).toBe(true);
    expect(fullyAway(slot, [])).toBe(false);
  });
});
