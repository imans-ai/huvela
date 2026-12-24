/**
 * The `br` Country Pack's implementation of the `compensation.employerCost` port.
 */
import { type EmployerCostPort, employerCostPort } from '../../../areas/compensation/ports';
import { implementPort } from '../../../kernel/country/ports';
import { Money, Rate, Ratio } from '../../../kernel/quantities';
import { br } from '../pack';

// Lei 8.212/1991 (employer contributions) and Lei 8.036/1990 (FGTS): estimates, not a payroll
// calculation.
// Do not infer a third-party rate from FPAS or assume a rate for an unmodelled regime.
const implementation: EmployerCostPort = {
  employerCost({ base, on, category, establishment, entity }) {
    if (category !== '101' && category !== '103') return [{ component: 'employer_loading', amount: null }];
    const thirteenth = base.times(Ratio.of(1, 12));
    const vacation = base.times(Ratio.of(1, 36));
    const contributionBase = base.plus(thirteenth).plus(vacation);
    const regular = entity.taxClassification === '99';
    const simplified = entity.taxClassification === '01';
    const { rat, fap, fapYear, fpas, thirdPartyCode } = establishment;
    const hasRat = typeof rat === 'string' && /^[123]$/.test(rat) && typeof fap === 'string' && /^\d+(\.\d+)?$/.test(fap) && fapYear === on.slice(0, 4);
    return [
      { component: 'thirteenth', amount: thirteenth },
      { component: 'vacation_premium', amount: vacation },
      { component: 'fgts', amount: contributionBase.times(Rate.percent(category === '103' ? '2' : '8')) },
      { component: 'cpp', amount: simplified ? Money.zero(base.currency.code) : regular ? contributionBase.times(Rate.percent('20')) : null },
      { component: 'rat_fap', amount: simplified ? Money.zero(base.currency.code) : regular && hasRat ? contributionBase.times(Rate.percent(rat).times(Rate.parse(fap))) : null },
      { component: 'third_parties', amount: simplified || (regular && typeof fpas === 'string' && thirdPartyCode === '0000') ? Money.zero(base.currency.code) : null },
    ];
  },
};

export const brEmployerCost = implementPort(br, employerCostPort, implementation, { level: 'partial' });
