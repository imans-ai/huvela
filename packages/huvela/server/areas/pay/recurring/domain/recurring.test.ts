/**
 * The closed Calculation Kinds as a recurring line values them: terms shaped against what the Pay
 * Element allows, valued on base pay or a resolved Rule Parameter, and the set a Movement carries
 * compared with the one in force.
 */
import { describe, expect, it } from 'vitest';
import { type RecurringTerms, fractionOfBase, planWrites, sameTerms, shapeTerms, termsText, valueTerms } from './recurring';

const ALL = ['fixed_amount', 'rate_of_base', 'quantity_times_unit', 'table_lookup'] as const;
const monthly = (amount: string | null) => ({ amount, payUnit: 'monthly', rowId: 'row-1' });

describe('shaping terms', () => {
  it('keeps each kind\'s operands and refuses what the element does not allow', () => {
    expect(shapeTerms({ proposed: { kind: 'fixed_amount', amount: '450,00' }, allowed: ALL }).terms).toEqual({ kind: 'fixed_amount', amount: '450.00' });
    expect(shapeTerms({ proposed: { kind: 'rate_of_base', rate: '0.3' }, allowed: ALL }).terms).toEqual({ kind: 'rate_of_base', rate: '0.3' });
    expect(shapeTerms({ proposed: { kind: 'quantity_times_unit', quantity: '2', unitValue: '15.5' }, allowed: ALL }).terms).toEqual({ kind: 'quantity_times_unit', quantity: '2', unitValue: '15.5' });
    expect(shapeTerms({ proposed: { kind: 'table_lookup', parameter: 'pay.union_contribution.amount' }, allowed: ALL }).terms).toEqual({ kind: 'table_lookup', parameter: 'pay.union_contribution.amount' });
    expect(shapeTerms({ proposed: { kind: 'rate_of_base', rate: '0.3' }, allowed: ['fixed_amount'] }).issues.map(issue => issue.labelKey)).toEqual(['huvela.pay.recurring.errors.calculation_not_allowed']);
    expect(shapeTerms({ proposed: { kind: 'net_pay' }, allowed: ALL }).issues.map(issue => issue.field)).toEqual([['kind']]);
  });

  it('refuses a missing, negative or zero amount, a rate above one and a malformed parameter, on the field', () => {
    const issue = (proposed: unknown) => shapeTerms({ proposed, allowed: ALL, prefix: ['terms'] }).issues.map(item => [item.field.join('.'), item.labelKey.split('.').at(-1)]);
    expect(issue({ kind: 'fixed_amount' })).toEqual([['terms.amount', 'amount']]);
    expect(issue({ kind: 'fixed_amount', amount: '-1' })).toEqual([['terms.amount', 'amount']]);
    expect(issue({ kind: 'fixed_amount', amount: '0' })).toEqual([['terms.amount', 'amount']]);
    expect(issue({ kind: 'rate_of_base', rate: '1.5' })).toEqual([['terms.rate', 'rate']]);
    expect(issue({ kind: 'quantity_times_unit', quantity: 'x' })).toEqual([['terms.quantity', 'quantity'], ['terms.unitValue', 'unit_value']]);
    expect(issue({ kind: 'table_lookup', parameter: 'Not A Key' })).toEqual([['terms.parameter', 'parameter']]);
  });

  it('sees equal terms whatever the written form of the number', () => {
    expect(sameTerms({ kind: 'fixed_amount', amount: '450.00' }, { kind: 'fixed_amount', amount: '450' })).toBe(true);
    expect(sameTerms({ kind: 'rate_of_base', rate: '0.30' }, { kind: 'rate_of_base', rate: '0.3' })).toBe(true);
    expect(sameTerms({ kind: 'rate_of_base', rate: '0.30' }, { kind: 'fixed_amount', amount: '0.30' })).toBe(false);
  });
});

describe('valuing a line with the closed Calculation Kinds', () => {
  const inputs = { currency: 'BRL', basePay: monthly('3500.00'), parameter: null };

  it('values a fixed amount, a rate of monthly base pay, a quantity times a unit value and a resolved parameter, each with its derivation', () => {
    expect(valueTerms({ kind: 'fixed_amount', amount: '450' }, ALL, inputs)).toMatchObject({ state: 'valued', amount: '450.00', currency: 'BRL', derivation: { kind: 'computed', calculation: 'fixed_amount' } });
    expect(valueTerms({ kind: 'rate_of_base', rate: '0.30' }, ALL, inputs)).toMatchObject({ state: 'valued', amount: '1050.00', derivation: { calculation: 'rate_of_base', pins: ['base_pay:row-1'] } });
    expect(valueTerms({ kind: 'quantity_times_unit', quantity: '3', unitValue: '12.345' }, ALL, inputs)).toMatchObject({ state: 'valued', amount: '37.04' });
    expect(valueTerms({ kind: 'table_lookup', parameter: 'pay.x.y' }, ALL, { ...inputs, parameter: { value: '42.10', pin: 'pay.x.y@br:2026.11.1' } }))
      .toMatchObject({ state: 'valued', amount: '42.10', derivation: { pins: ['pay.x.y@br:2026.11.1'] } });
  });

  it('rounds once to the cent at the line, half up', () => {
    expect(valueTerms({ kind: 'rate_of_base', rate: '0.333333' }, ALL, { ...inputs, basePay: monthly('1000.00') })).toMatchObject({ amount: '333.33' });
    expect(valueTerms({ kind: 'rate_of_base', rate: '0.0125' }, ALL, { ...inputs, basePay: monthly('1000.40') })).toMatchObject({ amount: '12.51' });
  });

  it('does not value a rate without a monthly base pay, nor a parameter that did not resolve, and says why', () => {
    expect(valueTerms({ kind: 'rate_of_base', rate: '0.3' }, ALL, { ...inputs, basePay: null })).toEqual({ state: 'not_valued', reason: 'no_base_pay' });
    expect(valueTerms({ kind: 'rate_of_base', rate: '0.3' }, ALL, { ...inputs, basePay: { amount: '12.50', payUnit: 'hourly', rowId: 'r' } })).toEqual({ state: 'not_valued', reason: 'base_not_monthly' });
    expect(valueTerms({ kind: 'rate_of_base', rate: '0.3' }, ALL, { ...inputs, basePay: monthly(null) })).toEqual({ state: 'not_valued', reason: 'no_base_pay' });
    expect(valueTerms({ kind: 'table_lookup', parameter: 'pay.x.y' }, ALL, inputs)).toEqual({ state: 'not_valued', reason: 'parameter_unresolved' });
    expect(valueTerms({ kind: 'rate_of_base', rate: '0.3' }, ['fixed_amount'], inputs)).toEqual({ state: 'not_valued', reason: 'refused' });
  });

  it('says the share of base pay a line is (the function bonus of CLT art. 62, II)', () => {
    const rate: RecurringTerms = { kind: 'rate_of_base', rate: '0.40' };
    expect(fractionOfBase(rate, valueTerms(rate, ALL, inputs), '3500.00')).toBe('0.40');
    const fixed: RecurringTerms = { kind: 'fixed_amount', amount: '1050' };
    expect(fractionOfBase(fixed, valueTerms(fixed, ALL, inputs), '3500.00')).toBe('0.3000');
    expect(fractionOfBase(fixed, valueTerms(fixed, ALL, inputs), null)).toBeNull();
  });
});

describe('the set a Movement carries', () => {
  const premium = { elementId: 'e-premium', terms: { kind: 'rate_of_base', rate: '0.30' } as RecurringTerms };
  const seniority = { elementId: 'e-seniority', terms: { kind: 'fixed_amount', amount: '200' } as RecurringTerms };

  it('starts what is new, changes what differs and ends what is left out', () => {
    const current = [{ ...premium, recurringId: 'r1' }, { ...seniority, recurringId: 'r2' }];
    const plan = planWrites([{ elementId: 'e-premium', terms: { kind: 'rate_of_base', rate: '0.40' } }, { elementId: 'e-function', terms: { kind: 'fixed_amount', amount: '900' } }], current);
    expect(plan.start.map(item => item.elementId)).toEqual(['e-function']);
    expect(plan.change.map(item => [item.recurringId, item.terms])).toEqual([['r1', { kind: 'rate_of_base', rate: '0.40' }]]);
    expect(plan.end.map(item => item.recurringId)).toEqual(['r2']);
  });

  it('writes nothing when the set is the one in force', () => {
    expect(planWrites([premium], [{ ...premium, recurringId: 'r1', terms: { kind: 'rate_of_base', rate: '0.3' } }])).toEqual({ start: [], change: [], end: [] });
  });

  it('describes terms without copy for the preview', () => {
    expect(termsText({ kind: 'fixed_amount', amount: '450.00' }, 'BRL')).toBe('450.00 BRL');
    expect(termsText({ kind: 'rate_of_base', rate: '0.3' }, null)).toBe('30 %');
    expect(termsText(null, null)).toBeNull();
  });
});
