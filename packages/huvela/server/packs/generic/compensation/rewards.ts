import { type RewardPayBasis, benefitChoicePort, rewardPayBasisPort } from '../../../areas/compensation/ports';
import { implementPort } from '../../../kernel/country/ports';
import { Ratio } from '../../../kernel/quantities';
import { generic } from '../pack';

const basis: RewardPayBasis = {
  annualise(amount, { unit }) {
    if (unit === 'annual') return { regular: amount };
    if (unit === 'monthly') return { regular: amount.times(Ratio.of(12)) };
    return null;
  },
};

export const genericRewardPayBasis = implementPort(generic, rewardPayBasisPort, basis);

export const genericBenefitChoice = implementPort(generic, benefitChoicePort, {
  newHireDays: 30,
  lifeEventDays: 30,
  reviewProgram: () => [],
  reviewElection: () => [],
});
