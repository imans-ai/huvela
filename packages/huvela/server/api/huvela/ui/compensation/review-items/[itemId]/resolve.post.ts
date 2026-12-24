import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { resolveReconciliationItem, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/review-items/[itemId]/resolve — resolves a reconciliation item (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.itemInput,
  operation: resolveReconciliationItem,
});
