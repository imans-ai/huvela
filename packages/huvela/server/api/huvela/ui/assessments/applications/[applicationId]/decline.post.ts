import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { assessmentsInputs, decline } from '../../../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/applications/[applicationId]/decline — declines an offer (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.applicationInput,
  operation: decline,
});
