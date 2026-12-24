import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { startCalibration, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/reviews/[id]/calibration — moves the review to calibration (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.idOnly,
  operation: startCalibration,
});
