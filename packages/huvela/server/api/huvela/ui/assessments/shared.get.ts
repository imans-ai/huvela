import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, sharedWithMe } from '../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/shared — the results shared with the viewer that are open today. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.empty,
  operation: sharedWithMe,
});
