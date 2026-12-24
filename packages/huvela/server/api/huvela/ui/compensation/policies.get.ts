import { defineHuvelaRoute } from '../../../../kernel/http';
import { compensationPolicies, compensationStructuresInputs } from '../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/policies — the policy parameters per Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.onQuery,
  operation: compensationPolicies,
});
