/**
 * The pure helpers of the recurring pay screens: terms of a Recurring Pay Element as a form holds
 * them and as the server takes them (a percentage typed by a person, a fraction kept without
 * floats), what each basis of a Deduction Authorisation asks for, and the badge colours.
 */
import { describe, expect, it } from 'vitest';
import { fractionOf, percentOf, termsOf, termsState } from '../../app/areas/pay/recurring/types';
import { BASES, BASIS_NEEDS, authorisationColor } from '../../app/areas/pay/authorisations/types';
import { requestColor } from '../../app/areas/pay/accounts/types';
import { BASIS_RULES } from '../../server/areas/pay/authorisations/domain/basis';

describe('terms of a recurring element', () => {
  it('turns a typed percentage into the fraction the server keeps and back, without floats', () => {
    expect(['45', '12,5', '100', '5', '0', '33.33', '1000'].map(fractionOf)).toEqual(['0.45', '0.125', '1', '0.05', '0', '0.3333', '10']);
    expect(fractionOf('abc')).toBeNull();
    expect(['0.45', '0.4000', '1', '0.125', '0.05', '0'].map(percentOf)).toEqual(['45', '40', '100', '12.5', '5', '0']);
  });

  it('sends only the fields of the calculation kind', () => {
    const state = { ...termsState(null, 'fixed_amount'), amount: ' 1400,50 ', percent: '40', quantity: '2', unitValue: '10' };
    expect(termsOf(state)).toEqual({ kind: 'fixed_amount', amount: '1400.50' });
    expect(termsOf({ ...state, kind: 'rate_of_base' })).toEqual({ kind: 'rate_of_base', rate: '0.4' });
    expect(termsOf({ ...state, kind: 'quantity_times_unit' })).toEqual({ kind: 'quantity_times_unit', quantity: '2', unitValue: '10' });
    expect(termsOf({ ...state, kind: 'table_lookup', parameter: ' pay.table ' })).toEqual({ kind: 'table_lookup', parameter: 'pay.table' });
    expect(termsState({ kind: 'rate_of_base', rate: '0.30' }, 'fixed_amount')).toMatchObject({ kind: 'rate_of_base', percent: '30' });
  });
});

describe('Deduction Authorisations', () => {
  it('knows what each basis asks for, as the server checks it', () => {
    expect(BASIS_NEEDS).toEqual(BASIS_RULES);
    expect(BASES.filter(basis => BASIS_NEEDS[basis].payee)).toEqual(['court_order', 'government_instruction']);
    expect(BASES.filter(basis => BASIS_NEEDS[basis].limit)).toEqual(['individual_authorisation', 'proven_advance']);
    expect(BASIS_NEEDS.collective_clause.evidence).toBe('clause');
    expect(BASIS_NEEDS.law).toEqual({ evidence: 'none', reference: false, payee: false, limit: false });
  });

  it('pairs each state with a colour; the label always goes with it', () => {
    expect(authorisationColor('active')).toBe('success');
    expect(authorisationColor('opposed')).toBe('warning');
    expect(requestColor('pending')).toBe('warning');
    expect(requestColor('refused')).toBe('error');
  });
});
