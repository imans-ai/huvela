import { describe, expect, it } from 'vitest';
import {
  type CompanyPolicyRow, type RuleParameter, fractionToPercent, percentToFraction, policyInput, policySchema, policyState, statusColor, valueCopy,
} from '../../app/kernel/rules/types';

/**
 * The pure part of the rules screens: a rate typed and shown as a percentage without floats, the
 * policy form's state and route input, and how a value is written in its unit.
 */
const premium: RuleParameter = { key: 'worktime.overtime_premium', type: 'rate', unit: 'fraction', labelKey: 'x', example: true };
const window: RuleParameter = { key: 'worktime.hour_bank_window', type: 'integer', unit: 'month', labelKey: 'x', example: true };

describe('percentages', () => {
  it('moves the decimal point exactly, both ways', () => {
    expect(fractionToPercent('0.6')).toBe('60');
    expect(fractionToPercent('0.075')).toBe('7.5');
    expect(fractionToPercent('1')).toBe('100');
    expect(fractionToPercent('0.123456789')).toBe('12.3456789');
    expect(percentToFraction('60')).toBe('0.6');
    expect(percentToFraction('7,5')).toBe('0.075');
    expect(percentToFraction('100')).toBe('1');
    expect(percentToFraction('sixty')).toBeNull();
  });
});

describe('the policy form', () => {
  it('starts from the current value, as a percentage for a rate', () => {
    const row: CompanyPolicyRow = {
      id: 'p', legalEntityId: 'le', legalEntityName: 'Alfa', country: 'BR', pack: 'br', parameter: premium, version: 2, on: '2026-11-14',
      current: { value: '0.6', note: 'Política', from: '2026-01-01', to: null },
    };
    expect(policyState(row, '2026-11-14')).toMatchObject({ legalEntityId: 'le', parameterKey: premium.key, from: '2026-11-14', value: '60', note: 'Política' });
  });

  it('sends the wire form of the value, or null to withdraw', () => {
    const state = { ...policyState(null, '2026-11-14'), legalEntityId: 'le', parameterKey: premium.key, value: '60' };
    expect(policyInput(state, premium)).toMatchObject({ value: '0.6', note: null, correction: false, reason: null });
    expect(policyInput({ ...state, parameterKey: window.key, value: '6' }, window).value).toBe(6);
    expect(policyInput({ ...state, withdraw: true }, premium).value).toBeNull();
  });

  it('asks for a value unless withdrawing, and a reason for a correction', () => {
    const state = { ...policyState(null, '2026-11-14'), legalEntityId: 'le', parameterKey: premium.key };
    expect(policySchema.safeParse(state).success).toBe(false);
    expect(policySchema.safeParse({ ...state, value: '60' }).success).toBe(true);
    expect(policySchema.safeParse({ ...state, value: '60', correction: true }).success).toBe(false);
  });
});

describe('values for people', () => {
  it('writes a rate as a percentage and a count of months with its plural', () => {
    expect(valueCopy('0.6', 'fraction')).toEqual({ key: 'huvela.rules.units.percent', params: { value: '60' }, plural: 1 });
    expect(valueCopy(6, 'month')).toEqual({ key: 'huvela.rules.units.month', params: { n: 6 }, plural: 6 });
    expect(statusColor('resolved')).toBe('success');
    expect(statusColor('stale_dataset')).toBe('error');
  });
});
