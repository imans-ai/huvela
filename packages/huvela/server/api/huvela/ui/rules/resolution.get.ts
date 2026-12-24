import { defineHuvelaRoute } from '../../../../kernel/http';
import { resolveRuleParameter, rulesInputs } from '../../../../kernel/rules';

/** GET /api/huvela/ui/rules/resolution — where a Rule Parameter's value comes from, for a relationship on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.policies.view',
  input: rulesInputs.resolutionQuery,
  operation: resolveRuleParameter,
});
