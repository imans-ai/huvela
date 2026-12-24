import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { assessmentsInputs, share } from '../../../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/results/[resultId]/shares — shares a result with one named Person or the viewer's manager. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.shareInput,
  operation: share,
  status: 201,
});
