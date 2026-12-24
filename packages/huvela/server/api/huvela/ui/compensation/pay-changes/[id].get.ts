import { defineHuvelaRoute } from '../../../../../kernel/http';
import { offCycleChange, compensationStructuresInputs } from '../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/pay-changes/[id] — one Off-cycle Pay Change. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationStructuresInputs.idOnly,
  operation: offCycleChange,
});
