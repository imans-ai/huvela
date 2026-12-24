import { defineHuvelaRoute } from '../../../../kernel/http';
import { reviewsInputs, teamReviews } from '../../../../areas/performance';

/** GET /api/huvela/ui/performance/team-reviews — the reviews the viewer conducts. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.nothing,
  operation: teamReviews,
});
