import { defineHuvelaRoute } from '../../../../../kernel/http';
import { myWorksheets, compensationReviewsInputs } from '../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/team/reviews — the reviews the viewer plans in. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.plan',
  input: compensationReviewsInputs.listQuery,
  operation: myWorksheets,
});
