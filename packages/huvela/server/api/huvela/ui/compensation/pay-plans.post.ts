import { defineHuvelaRoute } from '../../../../kernel/http';
import { savePayPlan, compensationStructuresInputs } from '../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/pay-plans — records a Pay Plan. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.payPlanInput,
  operation: savePayPlan,
  status: 201,
});
