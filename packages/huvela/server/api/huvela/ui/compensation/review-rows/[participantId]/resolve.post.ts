import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { resolveStaleRow, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/review-rows/[participantId]/resolve — keeps or excludes a stale row (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.staleInput,
  operation: resolveStaleRow,
});
