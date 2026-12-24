import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { propose, compensationReviewsInputs } from '../../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/team/review-rows/[participantId]/propose — a planner's proposal for a row (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.plan',
  input: compensationReviewsInputs.proposeInput,
  operation: propose,
});
