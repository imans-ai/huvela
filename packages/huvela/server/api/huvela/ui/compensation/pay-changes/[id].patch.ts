import { defineHuvelaRoute } from '../../../../../kernel/http';
import { proposeOffCycleChange, compensationStructuresInputs } from '../../../../../areas/compensation';

/** PATCH /api/huvela/ui/compensation/pay-changes/[id] — revises a draft Off-cycle Pay Change (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationStructuresInputs.offCycleChange,
  operation: proposeOffCycleChange,
});
