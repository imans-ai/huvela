import { type RewardPayBasis, benefitChoicePort, rewardPayBasisPort } from '../../../areas/compensation/ports';
import { implementPort } from '../../../kernel/country/ports';
import { HuvelaError } from '../../../kernel/errors';
import { Ratio } from '../../../kernel/quantities';
import { br } from '../pack';

const basis: RewardPayBasis = {
  annualise(amount, { unit, relationshipKind, base }) {
    if (unit === 'annual') return { regular: amount };
    if (unit !== 'monthly') return null;
    const regular = amount.times(Ratio.of(12));
    // Full-year illustration on current monthly base pay, not an accrual or payroll result.
    // CF art. 7 VIII/XVII and Law 4.090.
    // Fixed-pay status alone does not establish a recurring element's statutory incidence.
    if (!base || !['employee', 'apprentice'].includes(relationshipKind)) return { regular };
    return {
      regular,
      thirteenth: amount,
      vacationPremium: amount.times(Ratio.of(1, 3)).round({ mode: 'half_up', scale: amount.currency.exponent, point: 'statement' }),
    };
  },
};

export const brRewardPayBasis = implementPort(br, rewardPayBasisPort, basis);

export const brBenefitChoice = implementPort(br, benefitChoicePort, {
  newHireDays: 30,
  lifeEventDays: 30,
  reviewProgram(terms) {
    // Food/meal allocations cannot cross into general benefits (Lei 14.442).
    if (terms.wallets.some(({ categories }) => categories.some(category => ['food', 'meal'].includes(category))
      && categories.some(category => !['food', 'meal'].includes(category)))) {
      throw new HuvelaError('domain_rule_violated', { details: { rule: 'compensation.food_wallet_restricted' } });
    }
    if (terms.menu.some(({ category }) => category === 'transport')) throw new HuvelaError('domain_rule_violated', { details: { rule: 'compensation.transport_outside_wallet' } });
    return terms.unit === 'points' && terms.menu.some(({ category }) => category === 'health') ? ['health_points_review'] : [];
  },
  reviewElection(terms, lines) {
    // Employer points are not evidence of a worker's contribution for continuation rights.
    return terms.unit === 'points' && lines.some(({ category }) => category === 'health') ? ['health_points_review'] : [];
  },
});
