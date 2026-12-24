/**
 * Base pay and Pay Schedules as pure rules: shaping a proposed value, the decrease rule and the Pay
 * Periods a schedule generates.
 */
import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import {
  DECREASE_REASON_CLASSES, type ScheduleRules, isDecrease, periodContaining, periodsBetween, shapeBasePay,
} from './base-pay';

const day = (text: string) => LocalDate.parse(text);
const UNITS = ['hourly', 'monthly', 'per_unit', 'variable_only'] as const;
const shape = (proposed: unknown, extra: Partial<Parameters<typeof shapeBasePay>[0]> = {}) =>
  shapeBasePay({ proposed, currency: 'BRL', allowedUnits: UNITS, before: null, ...extra });

describe('shaping a base pay value', () => {
  it('reads an amount as an exact decimal in the Legal Entity\'s currency', () => {
    expect(shape({ amount: '4200', payUnit: 'monthly' })).toMatchObject({ value: { amount: '4200.00', currency: 'BRL', payUnit: 'monthly', unitDescription: null }, issues: [] });
    expect(shape({ amount: '4.200,5', payUnit: 'monthly' }).issues).toEqual([{ field: ['amount'], labelKey: 'huvela.pay.base.errors.amount_format' }]);
    expect(shape({ amount: '42,5', payUnit: 'hourly' }).value.amount).toBe('42.50');
    expect(shape({ amount: { amount: '100', currency: 'BRL' }, payUnit: 'monthly' }).issues).toEqual([]);
  });

  it('refuses another currency, a zero amount, a missing amount and a unit the pack does not allow', () => {
    const labels = (proposed: unknown) => shape(proposed).issues.map(issue => issue.labelKey.replace('huvela.pay.base.errors.', ''));
    expect(labels({ amount: { amount: '100', currency: 'EUR' }, payUnit: 'monthly' })).toEqual(['currency']);
    expect(labels({ amount: '0', payUnit: 'monthly' })).toEqual(['amount_positive']);
    expect(labels({ payUnit: 'monthly' })).toEqual(['amount_required']);
    expect(labels({ amount: '100', payUnit: 'annual' })).toEqual(['pay_unit_not_allowed']);
    expect(labels({ amount: '100', payUnit: 'yearly' })).toEqual(['pay_unit']);
  });

  it('keeps the amount out of variable pay, and asks what is paid per unit of work', () => {
    expect(shape({ payUnit: 'variable_only', unitDescription: 'Commission only' })).toMatchObject({ value: { amount: null, currency: null, payUnit: 'variable_only', unitDescription: 'Commission only' }, issues: [] });
    expect(shape({ amount: '10', payUnit: 'variable_only', unitDescription: 'x' }).issues).toEqual([{ field: ['amount'], labelKey: 'huvela.pay.base.errors.amount_for_variable_only' }]);
    expect(shape({ amount: '10', payUnit: 'per_unit' }).issues).toEqual([{ field: ['unitDescription'], labelKey: 'huvela.pay.base.errors.unit_description_required' }]);
  });

  it('keeps what is in force for what the proposal leaves out', () => {
    const before = shape({ amount: '1000', payUnit: 'hourly', payScheduleId: 'schedule-1' }).value;
    expect(shape({ amount: '1100' }, { before }).value).toMatchObject({ amount: '1100.00', payUnit: 'hourly', payScheduleId: 'schedule-1' });
  });
});

describe('a decrease', () => {
  const monthly = (amount: string) => shape({ amount, payUnit: 'monthly' }).value;

  it('is a lower amount in the same unit and currency, and only that', () => {
    expect(isDecrease(monthly('1000'), monthly('999.99'))).toBe(true);
    expect(isDecrease(monthly('1000'), monthly('1000'))).toBe(false);
    expect(isDecrease(monthly('1000'), monthly('1500'))).toBe(false);
    expect(isDecrease(null, monthly('1500'))).toBe(false);
    expect(isDecrease(monthly('1000'), shape({ amount: '1', payUnit: 'hourly' }).value)).toBe(false);
    expect(isDecrease(shape({ payUnit: 'variable_only', unitDescription: 'x' }).value, monthly('1'))).toBe(false);
  });

  it('is allowed by three reason classes', () => {
    expect([...DECREASE_REASON_CLASSES]).toEqual(['demotion', 'collective_adjustment', 'adjustment']);
  });
});

describe('Pay Periods', () => {
  const monthlyRules: ScheduleRules = { frequency: 'monthly', anchorDate: day('2026-01-01'), paymentRule: 'day_of_next_month', paymentOffset: 5, cutOffDays: 5 };

  it('cuts a monthly schedule into calendar months, with the cut-off and the payment date of its rules', () => {
    expect(periodContaining(monthlyRules, day('2026-02-17'))).toEqual({
      key: '2026-02', from: day('2026-02-01'), to: day('2026-02-28'), cutOff: day('2026-02-23'), paymentDate: day('2026-03-05'),
    });
    expect(periodContaining({ ...monthlyRules, paymentRule: 'period_end' }, day('2026-12-31')).paymentDate).toBe('2026-12-31');
    expect(periodContaining({ ...monthlyRules, paymentRule: 'days_after_period_end', paymentOffset: 3 }, day('2026-11-02')).paymentDate).toBe('2026-12-03');
  });

  it('cuts half months and counts weeks from the anchor', () => {
    const half: ScheduleRules = { ...monthlyRules, frequency: 'semimonthly', paymentRule: 'period_end' };
    expect(periodContaining(half, day('2026-11-20'))).toMatchObject({ key: '2026-11-b', from: day('2026-11-16'), to: day('2026-11-30') });
    const biweekly: ScheduleRules = { ...monthlyRules, frequency: 'biweekly', anchorDate: day('2026-11-02'), paymentRule: 'period_end' };
    expect(periodContaining(biweekly, day('2026-11-20'))).toMatchObject({ from: day('2026-11-16'), to: day('2026-11-29') });
  });

  it('lists the periods overlapping an interval, at most the limit', () => {
    expect(periodsBetween(monthlyRules, day('2026-11-15'), day('2027-01-02')).map(period => period.key)).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(periodsBetween(monthlyRules, day('2020-01-01'), day('2030-01-01'), 5)).toHaveLength(5);
  });
});
