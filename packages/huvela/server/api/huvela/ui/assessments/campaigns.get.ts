import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, campaigns } from '../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/campaigns — every campaign with its totals only. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.manage',
  input: assessmentsInputs.empty,
  operation: campaigns,
});
