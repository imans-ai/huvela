import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, myApplications } from '../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/applications — the viewer's Applications with their results. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.empty,
  operation: myApplications,
});
