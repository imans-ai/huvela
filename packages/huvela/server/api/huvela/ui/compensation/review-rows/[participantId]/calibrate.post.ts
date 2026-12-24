import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { calibrate, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/review-rows/[participantId]/calibrate — compensation's revision of a row (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.calibrateInput,
  operation: calibrate,
});
