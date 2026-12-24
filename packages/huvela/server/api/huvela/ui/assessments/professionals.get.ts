import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, professionals } from '../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/professionals — the registered professionals. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.manage',
  input: assessmentsInputs.empty,
  operation: professionals,
});
