import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../../kernel/time';
import { daysIn, periodProblem, returnOnOf, splitDays } from './split';

const day = (text: string) => LocalDate.parse(text);
const stretch = (from: string, to: string) => ({ startsOn: day(from), endsOn: day(to) });

describe('splitting a member\'s days beyond what they hold', () => {
  it('keeps every day under the type when nothing goes beyond', () => {
    expect(splitDays([stretch('2027-01-04', '2027-01-13')], 0)).toEqual({ main: [stretch('2027-01-04', '2027-01-13')], paid: [] });
  });

  it('puts the last days under paid leave, cutting the period that straddles the boundary', () => {
    expect(splitDays([stretch('2027-01-04', '2027-01-13')], 3)).toEqual({ main: [stretch('2027-01-04', '2027-01-10')], paid: [stretch('2027-01-11', '2027-01-13')] });
    expect(splitDays([stretch('2027-01-04', '2027-01-13'), stretch('2027-07-05', '2027-07-14')], 12)).toEqual({
      main: [stretch('2027-01-04', '2027-01-11')],
      paid: [stretch('2027-01-12', '2027-01-13'), stretch('2027-07-05', '2027-07-14')],
    });
  });

  it('clamps what goes beyond to the days there are', () => {
    expect(splitDays([stretch('2027-01-04', '2027-01-13')], 40)).toEqual({ main: [], paid: [stretch('2027-01-04', '2027-01-13')] });
    expect(splitDays([stretch('2027-01-04', '2027-01-13')], -2).paid).toEqual([]);
  });

  it('counts calendar days with both ends and finds the day of return', () => {
    expect(daysIn({ from: day('2027-02-25'), to: day('2027-03-06') })).toBe(10);
    expect(returnOnOf([stretch('2027-07-05', '2027-07-14'), stretch('2027-01-04', '2027-01-13')])).toBe('2027-07-15');
    expect(returnOnOf([])).toBeNull();
  });
});

describe('the periods of a draft', () => {
  it('names the first period that ends before it starts or overlaps the one before', () => {
    expect(periodProblem([stretch('2027-01-04', '2027-01-13'), stretch('2027-07-05', '2027-07-14')])).toBeNull();
    expect(periodProblem([stretch('2027-01-04', '2027-01-03')])).toEqual({ index: 0, rule: 'ends_before_start' });
    expect(periodProblem([stretch('2027-01-04', '2027-01-13'), stretch('2027-01-13', '2027-01-20')])).toEqual({ index: 1, rule: 'periods_overlap' });
  });
});
