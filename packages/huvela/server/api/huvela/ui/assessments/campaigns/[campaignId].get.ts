import { defineHuvelaRoute } from '../../../../../kernel/http';
import { assessmentsInputs, campaignTotals } from '../../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/campaigns/[campaignId] — one campaign's totals, for ten or more invited. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.manage',
  input: assessmentsInputs.campaignQuery,
  operation: campaignTotals,
});
