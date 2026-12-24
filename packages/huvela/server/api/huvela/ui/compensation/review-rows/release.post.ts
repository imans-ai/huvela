import { defineHuvelaRoute } from '../../../../../kernel/http';
import { release, compensationReviewsInputs } from '../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/review-rows/release — releases ready rows. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.release',
  input: compensationReviewsInputs.releaseInput,
  operation: release,
});
