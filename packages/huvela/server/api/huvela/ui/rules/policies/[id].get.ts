import { defineHuvelaRoute } from '../../../../../kernel/http';
import { getCompanyPolicy, rulesInputs } from '../../../../../kernel/rules';

/** GET /api/huvela/ui/rules/policies/[id] — one Company Policy with its history and its outcome against the law. */
export default defineHuvelaRoute({
  permission: 'huvela.policies.view',
  input: rulesInputs.policyQuery,
  operation: getCompanyPolicy,
});
