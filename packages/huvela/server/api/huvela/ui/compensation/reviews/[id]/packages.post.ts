import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { submitPackage, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/reviews/[id]/packages — submits the Decision Packages of one Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.packageInput,
  operation: submitPackage,
});
