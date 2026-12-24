/**
 * Money, date and month-day Rule Parameter values: their normal wire form, what
 * is refused, how they compare (money only in one currency and unit) and how they are stored.
 */
import { describe, expect, it } from 'vitest';
import { comparableRuleValues, compareRuleValues, decodeRuleValue, encodeRuleValue, isRuleValue, parseRuleValue, ruleValueKey, sameRuleValue, unitFits } from './values';

const brl = (amount: string, unit: 'per_month' | 'per_hour' = 'per_month') => ({ amount, currency: 'BRL', unit });

describe('money values', () => {
  it('normalise the amount to the currency\'s minor unit, and keep the currency and unit', () => {
    expect(parseRuleValue('money', { amount: ' 1621 ', currency: 'BRL', unit: 'per_month' })).toEqual(brl('1621.00'));
    expect(parseRuleValue('money', { amount: '12.5', currency: 'brl', unit: 'per_hour' })).toEqual(brl('12.50', 'per_hour'));
    expect(parseRuleValue('money', { amount: '1000', currency: 'JPY', unit: 'once' })).toEqual({ amount: '1000', currency: 'JPY', unit: 'once' });
    expect(parseRuleValue('money', { amount: '0.125', currency: 'BRL', unit: 'per_hour' })).toEqual(brl('0.125', 'per_hour'));
  });

  it('refuse a negative amount, an unknown currency or unit, and anything that is not an amount', () => {
    for (const raw of [
      { amount: '-1', currency: 'BRL', unit: 'per_month' },
      { amount: '10', currency: 'XYZ', unit: 'per_month' },
      { amount: '10', currency: 'BRL', unit: 'per_year' },
      { amount: 'ten', currency: 'BRL', unit: 'per_month' },
      { amount: 10, currency: 'BRL', unit: 'per_month' },
      '1621.00',
      1621,
      null,
    ]) {
      expect(() => parseRuleValue('money', raw), JSON.stringify(raw)).toThrow(expect.objectContaining({ code: 'invalid_input', i18nKey: 'huvela.rules.errors.value_money' }));
    }
  });

  it('compare exactly in one currency and unit, and not at all across them', () => {
    expect(compareRuleValues('money', brl('1621.00'), brl('1621.00'))).toBe(0);
    expect(compareRuleValues('money', brl('1620.99'), brl('1621.00'))).toBe(-1);
    expect(compareRuleValues('money', brl('2000.00'), brl('1621.00'))).toBe(1);
    expect(compareRuleValues('money', brl('20.00', 'per_hour'), brl('1621.00'))).toBeNull();
    expect(compareRuleValues('money', { amount: '2000.00', currency: 'EUR', unit: 'per_month' }, brl('1621.00'))).toBeNull();
    expect(comparableRuleValues('money', brl('1.00'), brl('2.00'))).toBe(true);
    expect(comparableRuleValues('money', brl('1.00'), brl('2.00', 'per_hour'))).toBe(false);
  });

  it('are stored as JSON text and read back, and have one canonical key', () => {
    const stored = encodeRuleValue(brl('1621.00'));
    expect(stored).toBe('{"amount":"1621.00","currency":"BRL","unit":"per_month"}');
    expect(decodeRuleValue('money', stored)).toEqual(brl('1621.00'));
    expect(ruleValueKey(brl('1621.00'))).toBe('BRL 1621.00 per_month');
    expect(sameRuleValue(brl('1621.00'), brl('1621.00'))).toBe(true);
    expect(sameRuleValue(brl('1621.00'), brl('1621.00', 'per_hour'))).toBe(false);
    expect(isRuleValue('money', brl('1621.00'))).toBe(true);
    expect(isRuleValue('money', brl('1621'))).toBe(false);
  });

  it('take money units only', () => {
    expect(unitFits('money', 'per_month')).toBe(true);
    expect(unitFits('money', 'once')).toBe(true);
    expect(unitFits('money', 'month')).toBe(false);
    expect(unitFits('integer', 'per_month')).toBe(false);
  });
});

describe('dates and month-days', () => {
  it('take a calendar date and a recurring day of the year, 29 February included', () => {
    expect(parseRuleValue('date', ' 2026-05-01 ')).toBe('2026-05-01');
    expect(parseRuleValue('month_day', '05-01')).toBe('05-01');
    expect(parseRuleValue('month_day', '02-29')).toBe('02-29');
    for (const raw of ['2026-02-30', '2026-5-1', '05-01', 20260501]) {
      expect(() => parseRuleValue('date', raw), String(raw)).toThrow(expect.objectContaining({ i18nKey: 'huvela.rules.errors.value_date' }));
    }
    for (const raw of ['13-01', '02-30', '04-31', '00-10', '5-1', '2026-05-01', 501]) {
      expect(() => parseRuleValue('month_day', raw), String(raw)).toThrow(expect.objectContaining({ i18nKey: 'huvela.rules.errors.value_month_day' }));
    }
    expect(unitFits('date', 'none')).toBe(true);
    expect(unitFits('month_day', 'day')).toBe(false);
  });

  it('compare in calendar order and are stored as written', () => {
    expect(compareRuleValues('date', '2026-05-01', '2026-12-31')).toBe(-1);
    expect(compareRuleValues('date', '2027-01-01', '2026-12-31')).toBe(1);
    expect(compareRuleValues('month_day', '05-01', '05-01')).toBe(0);
    expect(compareRuleValues('month_day', '12-01', '02-29')).toBe(1);
    expect(decodeRuleValue('date', encodeRuleValue('2026-05-01'))).toBe('2026-05-01');
    expect(decodeRuleValue('month_day', encodeRuleValue('05-01'))).toBe('05-01');
  });
});
