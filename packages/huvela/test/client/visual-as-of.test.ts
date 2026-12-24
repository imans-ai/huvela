/**
 * The pure rules of `AsOfScrubber`: tick navigation (nearest, previous, next), day arithmetic and
 * the position of a date on the slider.
 */
import { describe, expect, it } from 'vitest';
import { addDays, clampDate, daysBetween, isIsoDate, nearestTick, nextTick, percentOf, previousTick, tickRange } from '../../app/kernel/visual/as-of-ticks';

const ticks = [
  { date: '2026-09-01', label: 'Rename' },
  { date: '2026-03-15', label: 'Move' },
  { date: '2027-01-10', label: 'Reorganization' },
];

describe('tick navigation', () => {
  it('finds the tick closest to a date, the earlier one on a tie', () => {
    expect(nearestTick(ticks, '2026-03-20')?.label).toBe('Move');
    expect(nearestTick(ticks, '2026-12-25')?.label).toBe('Reorganization');
    expect(nearestTick(ticks, '2026-06-08')?.label).toBe('Move');
    expect(nearestTick([], '2026-01-01')).toBeNull();
  });

  it('steps to the previous and next tick strictly, whatever the order they were given in', () => {
    expect(previousTick(ticks, '2026-09-01')?.date).toBe('2026-03-15');
    expect(previousTick(ticks, '2026-03-15')).toBeNull();
    expect(nextTick(ticks, '2026-09-01')?.date).toBe('2027-01-10');
    expect(nextTick(ticks, '2027-01-10')).toBeNull();
    expect(nextTick(ticks, '2020-01-01')?.date).toBe('2026-03-15');
  });
});

describe('dates', () => {
  it('counts and adds whole days across month ends and leap days', () => {
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-03-01', '2026-02-27')).toBe(-2);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('holds a date between the limits', () => {
    expect(clampDate('2020-01-01', '2024-01-01', '2026-01-01')).toBe('2024-01-01');
    expect(clampDate('2030-01-01', '2024-01-01', '2026-01-01')).toBe('2026-01-01');
    expect(clampDate('2025-05-05', '2024-01-01', '2026-01-01')).toBe('2025-05-05');
  });

  it('recognises an ISO date', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2026-02-30x')).toBe(false);
    expect(isIsoDate('28/02/2026')).toBe(false);
    expect(isIsoDate('')).toBe(false);
  });

  it('places a date on the slider between 0 and 100', () => {
    expect(percentOf('2026-01-01', '2026-01-01', '2026-01-11')).toBe(0);
    expect(percentOf('2026-01-06', '2026-01-01', '2026-01-11')).toBe(50);
    expect(percentOf('2027-01-01', '2026-01-01', '2026-01-11')).toBe(100);
    expect(percentOf('2026-01-01', '2026-01-01', '2026-01-01')).toBe(0);
  });
});

describe('the slider limits', () => {
  it('reach from the first tick to a year after the last, and always include today', () => {
    expect(tickRange(ticks, '2026-11-14')).toEqual({ min: '2026-03-15', max: '2028-01-10' });
    expect(tickRange([], '2026-11-14')).toEqual({ min: '2026-11-14', max: '2027-11-14' });
    expect(tickRange([{ date: '2030-02-01', label: 'Later' }], '2026-11-14')).toEqual({ min: '2026-11-14', max: '2031-02-01' });
  });
});
