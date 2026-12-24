/**
 * Pay Elements and the four Calculation Kinds: pure. Huvela values a line only with a closed kind
 * whose base is one contractual fact or one fixed parameter, rounds once to the cent at the line
 * and keeps the derivation; nothing here is a tax, a charge or a net figure.
 */
import { describe, expect, it } from 'vitest';
import { type ElementShape, checkElement, nameIn, valueInputLine } from './elements';

const ALL = ['fixed_amount', 'rate_of_base', 'quantity_times_unit', 'table_lookup'] as const;

const element = (rest: Partial<ElementShape> = {}): ElementShape => ({
  code: 'bonus',
  names: { 'pt-br': 'Gratificação' },
  kind: 'earning',
  inputUnit: 'amount',
  calculationKinds: ['fixed_amount'],
  recurrence: 'one_off',
  changeChannel: 'command',
  fixedPay: false,
  ...rest,
});

describe('a Pay Element', () => {
  it('needs a snake_case code, a name and values from the closed lists', () => {
    expect(checkElement(element())).toEqual([]);
    expect(checkElement(element({ code: 'Bonus 1' })).map(issue => issue.field)).toEqual([['code']]);
    expect(checkElement(element({ names: { 'pt-br': ' ' } })).map(issue => issue.labelKey)).toEqual(['huvela.pay.elements.errors.name_required']);
    expect(checkElement(element({ names: { fr: 'Prime' } })).map(issue => issue.labelKey)).toEqual(['huvela.pay.elements.errors.name']);
  });

  it('counts as fixed pay, or changes through a Movement, only as an earning', () => {
    expect(checkElement(element({ kind: 'deduction', fixedPay: true })).map(issue => issue.field)).toEqual([['fixedPay']]);
    expect(checkElement(element({ kind: 'deduction', changeChannel: 'movement' })).map(issue => issue.field)).toEqual([['changeChannel']]);
  });

  it('shows its name in the reader\'s locale, then Portuguese of Brazil, then English', () => {
    expect(nameIn({ 'pt-br': 'Prêmio', 'en': 'Award' }, 'en')).toBe('Award');
    expect(nameIn({ 'pt-br': 'Prêmio', 'en': 'Award' }, 'es')).toBe('Prêmio');
    expect(nameIn({ en: 'Award' }, 'es')).toBe('Award');
    expect(nameIn({}, 'es')).toBe('');
  });
});

describe('the four Calculation Kinds', () => {
  it('values a fixed amount as it is, rounded to the cent', () => {
    expect(valueInputLine({ allowed: ALL, operands: { kind: 'fixed_amount', amount: '350' }, currency: 'BRL' })).toEqual({
      ok: true,
      amount: '350.00',
      derivation: { kind: 'computed', calculation: 'fixed_amount', operands: { kind: 'fixed_amount', amount: '350' }, pins: [] },
    });
  });

  it('values a rate of base pay and pins the base it read', () => {
    const valued = valueInputLine({ allowed: ALL, operands: { kind: 'rate_of_base', rate: '0.10', base: '3456.78', baseSource: 'base_pay', baseRef: 'row-1' }, currency: 'BRL' });
    expect(valued).toMatchObject({ ok: true, amount: '345.68', derivation: { calculation: 'rate_of_base', pins: ['base_pay:row-1'] } });
  });

  it('values a quantity times a unit value', () => {
    expect(valueInputLine({ allowed: ALL, operands: { kind: 'quantity_times_unit', quantity: '3', unitValue: '82.50' }, currency: 'BRL' })).toMatchObject({ ok: true, amount: '247.50' });
  });

  it('values a table lookup with the pin that resolved it', () => {
    expect(valueInputLine({ allowed: ALL, operands: { kind: 'table_lookup', value: '189.9', pin: 'rules:meal:v3' }, currency: 'EUR' })).toMatchObject({ ok: true, amount: '189.90', derivation: { pins: ['rules:meal:v3'] } });
  });

  it('rounds once, at the line: half a cent goes up', () => {
    // 0.333 × 1000.005 = 333.001665 before rounding; the line keeps two places only at the end.
    expect(valueInputLine({ allowed: ALL, operands: { kind: 'rate_of_base', rate: '0.333', base: '1000.005', baseSource: 'statutory_parameter', baseRef: 'minimum-wage' }, currency: 'BRL' })).toMatchObject({ amount: '333.00' });
    expect(valueInputLine({ allowed: ALL, operands: { kind: 'quantity_times_unit', quantity: '1.5', unitValue: '10.01' }, currency: 'BRL' })).toMatchObject({ amount: '15.02' });
    expect(valueInputLine({ allowed: ALL, operands: { kind: 'quantity_times_unit', quantity: '0.5', unitValue: '0.01' }, currency: 'BRL' })).toMatchObject({ amount: '0.01' });
  });

  it('refuses a kind the element does not allow, and a malformed operand', () => {
    expect(valueInputLine({ allowed: ['fixed_amount'], operands: { kind: 'rate_of_base', rate: '0.1', base: '100', baseSource: 'base_pay', baseRef: 'x' }, currency: 'BRL' }))
      .toEqual({ ok: false, issue: { field: ['calculation'], labelKey: 'huvela.pay.elements.errors.calculation_not_allowed' } });
    expect(valueInputLine({ allowed: ALL, operands: { kind: 'quantity_times_unit', quantity: 'three', unitValue: '1' }, currency: 'BRL' }))
      .toEqual({ ok: false, issue: { field: ['operands', 'quantity'], labelKey: 'huvela.pay.elements.errors.operand' } });
  });
});
