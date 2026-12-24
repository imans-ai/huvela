import { describe, expect, it } from 'vitest';
import { gapToMinimum, normalise, positionOf } from './measure';

const monthly = { currency: 'BRL', basis: 'monthly' as const, referenceWeeklyHours: '44', monthlyDivisor: '220', paymentsPerYear: 13 };
const range = { gradeId: 'g4', min: '4500.00', midpoint: '5400.00', max: '6300.00', steps: [] };

describe('normalise', () => {
  it('scales a part-time monthly pay to the structure\'s reference hours', () => {
    expect(normalise({ amount: '2700.00', currency: 'BRL', basis: 'monthly', weeklyHours: '22' }, monthly))
      .toEqual({ status: 'normalised', amount: '5400.00', fteFactor: '2.0000' });
    expect(normalise({ amount: '5400.00', currency: 'BRL', basis: 'monthly', weeklyHours: '44' }, monthly))
      .toEqual({ status: 'normalised', amount: '5400.00', fteFactor: '1.0000' });
  });

  it('converts an hourly pay through the monthly divisor without scaling it by hours', () => {
    expect(normalise({ amount: '25.00', currency: 'BRL', basis: 'hourly', weeklyHours: '20' }, monthly))
      .toEqual({ status: 'normalised', amount: '5500.00', fteFactor: '1.0000' });
  });

  it('compares a part-timer\'s monthly pay with an hourly structure at their full-time rate', () => {
    const hourly = { ...monthly, basis: 'hourly' as const };
    expect(normalise({ amount: '2750.00', currency: 'BRL', basis: 'monthly', weeklyHours: '22' }, hourly))
      .toEqual({ status: 'normalised', amount: '25.00', fteFactor: '2.0000' });
  });

  it('converts an annual pay through the payments in a year', () => {
    const lisbon = { currency: 'EUR', basis: 'monthly' as const, referenceWeeklyHours: '40', monthlyDivisor: null, paymentsPerYear: 14 };
    expect(normalise({ amount: '42000.00', currency: 'EUR', basis: 'annual', weeklyHours: '40' }, lisbon))
      .toEqual({ status: 'normalised', amount: '3000.00', fteFactor: '1.0000' });
    expect(normalise({ amount: '3000.00', currency: 'EUR', basis: 'monthly', weeklyHours: '40' }, { ...lisbon, basis: 'annual' }))
      .toMatchObject({ amount: '42000.00' });
  });

  it('says why when it cannot compare: another currency, no hours, no divisor', () => {
    expect(normalise({ amount: '5000', currency: 'EUR', basis: 'monthly', weeklyHours: '44' }, monthly)).toEqual({ status: 'unavailable', reason: 'currency_mismatch' });
    expect(normalise({ amount: '5000', currency: 'BRL', basis: 'monthly', weeklyHours: null }, monthly)).toEqual({ status: 'unavailable', reason: 'no_hours' });
    expect(normalise({ amount: '30', currency: 'BRL', basis: 'hourly', weeklyHours: '44' }, { ...monthly, monthlyDivisor: null }))
      .toEqual({ status: 'unavailable', reason: 'no_divisor' });
  });
});

describe('positionOf', () => {
  it('gives the compa-ratio and the Range Position, the position not clamped', () => {
    expect(positionOf('5400.00', range)).toMatchObject({ compaRatio: '1.0000', rangePosition: '0.5000', belowMinimum: false, aboveMaximum: false });
    expect(positionOf('4050.00', range)).toMatchObject({ compaRatio: '0.7500', rangePosition: '-0.2500', belowMinimum: true });
    expect(positionOf('7200.00', range)).toMatchObject({ rangePosition: '1.5000', aboveMaximum: true });
  });

  it('has no Range Position for a zero-width range', () => {
    expect(positionOf('3000', { ...range, min: '3000', midpoint: '3000', max: '3000' })).toMatchObject({ compaRatio: '1.0000', rangePosition: null });
  });

  it('names the Step whose value equals the pay', () => {
    const steps = { gradeId: 'g1', min: '1750.00', midpoint: '1950.00', max: '2150.00', steps: [{ code: 'S1', value: '1750.00' }, { code: 'S2', value: '1950.00' }, { code: 'S3', value: '2150.00' }] };
    expect(positionOf('1950', steps).stepCode).toBe('S2');
    expect(positionOf('1960', steps).stepCode).toBeNull();
  });

  it('gives the gap to the minimum, zero when not below', () => {
    expect(gapToMinimum('4000.00', range)).toBe('500.00');
    expect(gapToMinimum('5000.00', range)).toBe('0.00');
  });
});
