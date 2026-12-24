import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { launchReview, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/reviews/[id]/launch — freezes the population and issues the planners' Grants (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.launch',
  input: compensationReviewsInputs.idOnly,
  operation: launchReview,
});
