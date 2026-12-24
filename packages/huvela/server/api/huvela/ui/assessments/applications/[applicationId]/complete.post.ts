import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { assessmentsInputs, complete } from '../../../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/applications/[applicationId]/complete — sends the answers and scores them. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.completeInput,
  operation: complete,
});
