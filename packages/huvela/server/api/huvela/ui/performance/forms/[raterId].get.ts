import { defineHuvelaRoute } from '../../../../../kernel/http';
import { reviewsInputs, form } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/forms/[raterId] — one of the viewer's forms with its draft. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.raterRef,
  operation: form,
});
