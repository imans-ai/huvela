import { defineHuvelaRoute } from '../../../../kernel/http';
import { offCycleChanges, compensationStructuresInputs } from '../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/pay-changes — the Off-cycle Pay Changes the viewer reaches (`?states=draft,pending`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationStructuresInputs.offCycleQuery,
  operation: offCycleChanges,
});
