import { defineHuvelaRoute } from '../../../../kernel/http';
import { listPayPlans, compensationStructuresInputs } from '../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/pay-plans — the Pay Plan records. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.nothing,
  operation: listPayPlans,
});
