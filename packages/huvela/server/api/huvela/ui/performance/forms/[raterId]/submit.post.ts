import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reviewsInputs, submitForm } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/forms/[raterId]/submit — sends the viewer's answers (send an idempotency key). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.submitInput,
  operation: submitForm,
});
