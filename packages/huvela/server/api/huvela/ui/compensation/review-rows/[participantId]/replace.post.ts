import { compensationReviewsInputs, replaceStaleOutcome } from '../../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.replaceStaleInput,
  operation: replaceStaleOutcome,
});
