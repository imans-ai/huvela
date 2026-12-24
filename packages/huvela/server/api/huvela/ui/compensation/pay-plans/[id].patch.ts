import { defineHuvelaRoute } from '../../../../../kernel/http';
import { savePayPlan, compensationStructuresInputs } from '../../../../../areas/compensation';

/** PATCH /api/huvela/ui/compensation/pay-plans/[id] — changes a Pay Plan record (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.payPlanChange,
  operation: savePayPlan,
});
