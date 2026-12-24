import { defineHuvelaRoute } from '../../../../kernel/http';
import { listCompanyPolicies, rulesInputs } from '../../../../kernel/rules';

/** GET /api/huvela/ui/rules/policies — the Company Policies with their value today, and the Rule Parameters. */
export default defineHuvelaRoute({
  permission: 'huvela.policies.view',
  input: rulesInputs.policiesQuery,
  operation: listCompanyPolicies,
});
