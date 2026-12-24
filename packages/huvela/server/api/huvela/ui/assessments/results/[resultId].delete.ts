import { defineHuvelaRoute } from '../../../../../kernel/http';
import { assessmentsInputs, deleteMyResult } from '../../../../../areas/assessments';

/** DELETE /api/huvela/ui/assessments/results/[resultId] — deletes one of the viewer's results (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.resultQuery,
  operation: deleteMyResult,
});
