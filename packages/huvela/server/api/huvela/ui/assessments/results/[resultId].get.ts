import { defineHuvelaRoute } from '../../../../../kernel/http';
import { assessmentsInputs, myResult } from '../../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/results/[resultId] — one of the viewer's results. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.resultQuery,
  operation: myResult,
});
