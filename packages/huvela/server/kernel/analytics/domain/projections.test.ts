import { expect, it } from 'vitest';
import { LocalDate } from '../../time';
import { attritionAssumption, projectionMonths, recordedFuture, runRate, samePeriodLastYear } from './projections';

const day = LocalDate.parse;
const months = projectionMonths(day('2026-11-14'));

it('carries stock forward, adds confirmed starts and subtracts exits only after their last active day', () => {
  expect(months).toHaveLength(12);
  expect(months.at(-1)).toEqual({ from: '2027-11-01', to: '2027-11-30' });
  expect(recordedFuture(months, [{ value: 0.5, from: day('2026-11-14'), through: day('2026-12-31') },
    { value: 0.75, from: day('2026-12-10'), through: null }]).slice(0, 3)).toEqual([1.25, 0.75, 0.75]);
});

it('uses the arithmetic mean of exactly the last three closed months, preserving missing inputs', () => {
  expect(runRate([900, 6, 12, 18])).toBe(12);
  expect(runRate([6, null, 18])).toBeNull();
  expect(runRate([12, 18])).toBeNull();
});

it('looks up matching calendar months only once thirteen closed months exist', () => {
  const history = new Map(projectionMonths(day('2025-09-30')).map(({ from }, index) => [from, index + 1] as const));
  expect(samePeriodLastYear(months, history)).toEqual(Array.from({ length: 12 }, () => null));
  history.set(day('2026-10-01'), 13);
  expect(samePeriodLastYear(months, history)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, null]);
});

it('shows attrition in headcount, and only above both population thresholds', () => {
  expect(attritionAssumption([60, 60], 29, 6)).toBeNull();
  expect(attritionAssumption([60, 60], 60, 4)).toBeNull();
  expect(attritionAssumption([60, 60], 60, 12)).toEqual([59, 58]);
});
