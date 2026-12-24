import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, catalogue } from '../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/catalogue — the instruments the viewer may take, and why not when they cannot. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.empty,
  operation: catalogue,
});
