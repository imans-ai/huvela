import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { assessmentsInputs, professionalResult } from '../../../../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/professional/applications/[applicationId]/result — the result of an Application the viewer applies. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.apply',
  input: assessmentsInputs.applicationInput,
  operation: professionalResult,
});
