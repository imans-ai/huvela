import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reviewsInputs, saveAnswers } from '../../../../../../areas/performance';

/** PUT /api/huvela/ui/performance/forms/[raterId]/draft — saves the viewer's unsent answers. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.draftInput,
  operation: saveAnswers,
});
