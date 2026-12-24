import { compensationReviewsInputs, splitBudget } from '../../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.plan',
  input: compensationReviewsInputs.splitBudgetInput,
  operation: splitBudget,
});
