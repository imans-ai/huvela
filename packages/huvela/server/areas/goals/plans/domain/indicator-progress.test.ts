import { expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { indicatorProgress } from './indicator-progress';
import type { ProgressLine } from './progress';

it('applies latest, sum and average only to values in the measurement window', () => {
  const day = LocalDate.parse;
  const line: ProgressLine = { id: 'traffic', state: 'active', kind: 'number', direction: 'increase', startValue: '0', targetValue: '20', startsOn: day('2026-01-02'), dueOn: day('2026-01-05'), bound: null, lowerValue: null, upperValue: null, observationCadence: null, milestones: [], pace: false, weight: '1' };
  const readings = ['20', '4', '8', '20'].map((value, index) => ({ value, asOf: day(`2026-01-0${index + 1}`) }));
  const on = day('2026-01-03');
  expect(indicatorProgress(line, readings, 'latest', on)).toMatchObject({ current: '8', progress: 0.4 });
  expect(indicatorProgress(line, readings, 'sum', on)).toMatchObject({ current: '12', progress: 0.6 });
  expect(indicatorProgress(line, readings, 'average', on)).toMatchObject({ current: '6', progress: 0.3 });
  expect(indicatorProgress(line, readings, 'average', day('2026-01-01'))).toMatchObject({ current: null, progress: null, coverage: 0 });
});
