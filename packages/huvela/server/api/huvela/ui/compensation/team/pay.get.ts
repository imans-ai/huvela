import { defineHuvelaRoute } from '../../../../../kernel/http';
import { teamPay, compensationStructuresInputs } from '../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/team/pay — my reports with their ranges where shared with managers. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: compensationStructuresInputs.onQuery,
  operation: teamPay,
});
