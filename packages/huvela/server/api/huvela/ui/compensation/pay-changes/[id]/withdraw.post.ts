import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { withdrawOffCycleChange, compensationStructuresInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/pay-changes/[id]/withdraw — withdraws a draft or a pending change, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationStructuresInputs.withdrawOffCycleInput,
  operation: withdrawOffCycleChange,
});
