import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reviewsInputs, reopenSubmission } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/forms/[raterId]/reopen — takes back the viewer's own submission while the review collects. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.raterRef,
  operation: reopenSubmission,
});
