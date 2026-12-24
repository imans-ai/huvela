import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reviewsInputs, returnSubmission } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/forms/[raterId]/return — HR hands a submission back with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.manage',
  input: reviewsInputs.returnInput,
  operation: returnSubmission,
});
