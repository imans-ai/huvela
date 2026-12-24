import { defineHuvelaRoute } from '../../../../kernel/http';
import { proposeOffCycleChange, compensationStructuresInputs } from '../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/pay-changes — proposes an Off-cycle Pay Change (a draft, reviewed against the range). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationStructuresInputs.offCycleInput,
  operation: proposeOffCycleChange,
  status: 201,
});
