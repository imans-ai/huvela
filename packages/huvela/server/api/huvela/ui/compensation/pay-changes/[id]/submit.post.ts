import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { submitOffCycleChange, compensationStructuresInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/pay-changes/[id]/submit — sends a draft to its route (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationStructuresInputs.idOnly,
  operation: submitOffCycleChange,
});
