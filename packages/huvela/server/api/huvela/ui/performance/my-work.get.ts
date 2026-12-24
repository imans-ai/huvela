import { defineHuvelaRoute } from '../../../../kernel/http';
import { reviewsInputs, myWork } from '../../../../areas/performance';

/** GET /api/huvela/ui/performance/my-work — forms, Conclusions and releases waiting for the viewer. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.nothing,
  operation: myWork,
});
