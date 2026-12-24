import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reviewsInputs, declineAcknowledgement } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/reviews/[reviewId]/decline — the reviewee declines to acknowledge. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.declineInput,
  operation: declineAcknowledgement,
});
