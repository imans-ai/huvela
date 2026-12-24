import { defineHuvelaRoute } from '../../../../kernel/http';
import { fileReviewRequest, compensationReviewsInputs } from '../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/pay-review-requests — a manager asks for a report's pay to be reviewed. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.request',
  input: compensationReviewsInputs.requestInput,
  operation: fileReviewRequest,
});
