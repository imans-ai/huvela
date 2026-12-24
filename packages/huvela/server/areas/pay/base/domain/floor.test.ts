/**
 * The floor comparison across Pay Units and contracted hours: pure.
 */
import { describe, expect, it } from 'vitest';
import {
  FULL_TIME_WEEKLY_HOURS, type UnitFactors, compareAcrossUnits, floorBlocks, floorWarns, hoursBandOf, hoursOfBand, monthlyEquivalent, uncheckedFloor,
} from './floor';

/** Brazil's working reading: 220 hours for the 44-hour week, 30 days, 30/7 weeks, two fortnights. */
const FACTORS: UnitFactors = { hourlyWeeksPerMonth: 5, dailyPerMonth: 30, weeklyPerMonth: 4.2857, fortnightlyPerMonth: 2 };
const FLOOR = '1621.00';

const compare = (amount: string, payUnit: Parameters<typeof compareAcrossUnits>[0]['payUnit'], weeklyHours: number | null = null, floor = FLOOR, floorHours = FULL_TIME_WEEKLY_HOURS) =>
  compareAcrossUnits({ amount, payUnit, weeklyHours, floor, floorHours, factors: FACTORS });

describe('a month of the floor\'s hours', () => {
  it('multiplies an hourly amount by the hours of the month, and the other units by their factor', () => {
    expect(monthlyEquivalent({ amount: '7.37', payUnit: 'hourly', weeklyHours: null, floorHours: 44, factors: FACTORS })).toBe('1621.4000');
    expect(monthlyEquivalent({ amount: '54.04', payUnit: 'daily', weeklyHours: null, floorHours: 44, factors: FACTORS })).toBe('1621.2000');
    expect(monthlyEquivalent({ amount: '1621.00', payUnit: 'monthly', weeklyHours: null, floorHours: 44, factors: FACTORS })).toBe('1621.0000');
    expect(monthlyEquivalent({ amount: '810.50', payUnit: 'fortnightly', weeklyHours: null, floorHours: 44, factors: FACTORS })).toBe('1621.0000');
    expect(monthlyEquivalent({ amount: '378.25', payUnit: 'weekly', weeklyHours: null, floorHours: 44, factors: FACTORS })).toBe('1621.0660');
  });

  it('has no monthly meaning for pay per unit of work, variable pay or an annual amount', () => {
    for (const payUnit of ['per_unit', 'variable_only', 'annual'] as const) {
      expect(monthlyEquivalent({ amount: '100', payUnit, weeklyHours: null, floorHours: 44, factors: FACTORS }), payUnit).toBeNull();
    }
  });

  it('scales a part-time amount up to the floor\'s hours, never an hourly one, and never a full-time one down', () => {
    expect(monthlyEquivalent({ amount: '810.50', payUnit: 'monthly', weeklyHours: 22, floorHours: 44, factors: FACTORS })).toBe('1621.0000');
    expect(monthlyEquivalent({ amount: '7.37', payUnit: 'hourly', weeklyHours: 22, floorHours: 44, factors: FACTORS })).toBe('1621.4000');
    expect(monthlyEquivalent({ amount: '2000.00', payUnit: 'monthly', weeklyHours: 44, floorHours: 44, factors: FACTORS })).toBe('2000.0000');
    expect(monthlyEquivalent({ amount: '2000.00', payUnit: 'monthly', weeklyHours: 48, floorHours: 44, factors: FACTORS })).toBe('2000.0000');
  });
});

describe('comparing with the floor', () => {
  it('reaches the floor at the floor, and is below one cent under it', () => {
    expect(compare('1621.00', 'monthly')).toEqual({ reaches: true, compared: '1621.0000' });
    expect(compare('1620.99', 'monthly')).toEqual({ reaches: false, compared: '1620.9900' });
  });

  it('compares across units', () => {
    expect(compare('7.37', 'hourly')?.reaches).toBe(true);
    expect(compare('7.36', 'hourly')?.reaches).toBe(false);
    expect(compare('54.04', 'daily')?.reaches).toBe(true);
    expect(compare('50', 'daily')?.reaches).toBe(false);
    expect(compare('800.00', 'fortnightly')?.reaches).toBe(false);
  });

  it('compares across contracted hours', () => {
    expect(compare('810.50', 'monthly', 22)?.reaches).toBe(true);
    expect(compare('800.00', 'monthly', 22)?.reaches).toBe(false);
    // A floor stated for 36 hours is compared as a month of 36 hours.
    expect(compare('1400.00', 'monthly', 36, '1326.00', 36)?.reaches).toBe(true);
    expect(compare('7.36', 'hourly', 36, '1326.00', 36)?.reaches).toBe(false);
  });

  it('answers nothing for a unit it cannot compare', () => {
    expect(compare('100', 'per_unit')).toBeNull();
  });
});

describe('hours bands', () => {
  it('puts a contract in the smallest band that holds its hours', () => {
    expect(hoursBandOf(20)).toBe('h20');
    expect(hoursBandOf(21)).toBe('h25');
    expect(hoursBandOf(36)).toBe('h36');
    expect(hoursBandOf(44)).toBe('h44');
    expect(hoursBandOf(45)).toBeNull();
    expect(hoursBandOf(null)).toBeNull();
    expect(hoursBandOf(0)).toBeNull();
    expect(hoursOfBand('h30')).toBe(30);
    expect(hoursOfBand('x')).toBeNull();
  });
});

describe('what a status does', () => {
  const reference = { amount: FLOOR, currency: 'BRL', weeklyHours: 44, comparedAmount: '1000.0000', source: 'Decreto 12.797/2025' };

  it('blocks a Movement only below a floor with no exception, and warns only on review', () => {
    expect(floorBlocks({ state: 'below', floor: reference, exception: false })).toBe(true);
    expect(floorBlocks({ state: 'below', floor: reference, exception: true })).toBe(false);
    expect(floorBlocks({ state: 'at_or_above', floor: reference })).toBe(false);
    expect(floorBlocks({ state: 'needs_review', reason: 'conflict' })).toBe(false);
    expect(floorBlocks({ state: 'needs_review', reason: 'stale_dataset' })).toBe(false);
    expect(floorBlocks({ state: 'not_checked', reason: 'no_floor' })).toBe(false);
    expect(floorWarns({ state: 'needs_review', reason: 'needs_review' })).toBe(true);
    expect(floorWarns({ state: 'below', floor: reference, exception: false })).toBe(false);
  });

  it('says there is no amount for pay that is only variable', () => {
    expect(uncheckedFloor(null)).toEqual({ state: 'not_checked', reason: 'no_amount' });
    expect(uncheckedFloor('100.00', 'no_floor')).toEqual({ state: 'not_checked', reason: 'no_floor' });
  });
});
