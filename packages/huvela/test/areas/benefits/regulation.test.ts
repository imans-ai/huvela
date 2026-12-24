import { expect, it } from 'vitest';
import { Money } from '../../../server/kernel/quantities';
import { brBenefitsRegulation } from '../../../server/packs/br/benefits';

it('caps the transport deduction at actual cost or six per cent of monthly basic pay', () => {
  const rules = brBenefitsRegulation.implementation;
  const base = Money.parse('3000', 'BRL');
  expect(rules.transportShare(base, Money.parse('200', 'BRL'))).toEqual({ amount: '180.00', verdict: 'salary_cap' });
  expect(rules.transportShare(base, Money.parse('100', 'BRL'))).toEqual({ amount: '100.00', verdict: 'actual_cost' });
});
