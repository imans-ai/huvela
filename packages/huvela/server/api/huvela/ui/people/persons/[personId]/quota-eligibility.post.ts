import { recordQuotaEligibility, protectedInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/persons/[personId]/quota-eligibility — records a Quota Eligibility at a Legal Entity, no clinical text (send `If-Match` when one is current). */
export default defineHuvelaRoute({
  permission: 'huvela.protected.manage',
  input: protectedInputs.recordQuotaEligibilityInput,
  operation: recordQuotaEligibility,
});
