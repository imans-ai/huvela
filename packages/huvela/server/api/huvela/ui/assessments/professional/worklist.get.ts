import { defineHuvelaRoute } from '../../../../../kernel/http';
import { assessmentsInputs, professionalWorklist } from '../../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/professional/worklist — the Applications the viewer applies, never a score. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.apply',
  input: assessmentsInputs.empty,
  operation: professionalWorklist,
});
