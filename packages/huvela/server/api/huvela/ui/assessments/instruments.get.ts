import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, instruments } from '../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/instruments — every instrument with its gates as a checklist. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.manage',
  input: assessmentsInputs.empty,
  operation: instruments,
});
