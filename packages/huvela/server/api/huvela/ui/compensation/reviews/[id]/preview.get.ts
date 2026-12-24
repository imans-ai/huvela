import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { previewPopulation, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/reviews/[id]/preview — who would be in the review and why. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.idOnly,
  operation: previewPopulation,
});
