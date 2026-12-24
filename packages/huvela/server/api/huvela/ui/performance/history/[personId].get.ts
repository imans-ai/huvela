import { defineHuvelaRoute } from '../../../../../kernel/http';
import { reviewsInputs, history } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/history/[personId] — the released reviews of a Person the viewer may see. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.personRef,
  operation: history,
});
