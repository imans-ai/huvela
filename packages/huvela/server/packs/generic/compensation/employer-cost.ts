/**
 * The `generic` Country Pack's implementation of the `compensation.employerCost` port.
 */
import { type EmployerCostPort, employerCostPort } from '../../../areas/compensation/ports';
import { implementPort } from '../../../kernel/country/ports';
import { Money, Rate, Ratio } from '../../../kernel/quantities';
import { generic } from '../pack';

const implementation: EmployerCostPort = {
  employerCost({ base, assumption }) {
    if (!assumption || assumption.currency !== base.currency.code) return [{ component: 'employer_loading', amount: null }];
    const extraPay = base.times(Ratio.of(assumption.paymentsPerYear - 12, 12));
    return [
      { component: 'extra_payments', amount: extraPay },
      { component: 'employer_loading', amount: base.plus(extraPay).times(Rate.parse(assumption.rate)).plus(Money.parse(assumption.fixedMonthly, assumption.currency)) },
    ];
  },
};

export const genericEmployerCost = implementPort(generic, employerCostPort, implementation, { level: 'partial' });
