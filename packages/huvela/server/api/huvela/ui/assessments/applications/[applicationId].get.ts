import { defineHuvelaRoute } from '../../../../../kernel/http';
import { assessmentsInputs, applicationToAnswer } from '../../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/applications/[applicationId] — the items to answer and the saved draft. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.applicationInput,
  operation: applicationToAnswer,
});
