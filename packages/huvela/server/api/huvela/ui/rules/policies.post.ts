import { defineHuvelaRoute } from '../../../../kernel/http';
import { rulesInputs, setCompanyPolicy } from '../../../../kernel/rules';

/** POST /api/huvela/ui/rules/policies — sets a Company Policy's value from a date (send `If-Match`, `"0"` for a new one). */
export default defineHuvelaRoute({
  permission: 'huvela.policies.manage',
  input: rulesInputs.policyInput,
  operation: setCompanyPolicy,
});
