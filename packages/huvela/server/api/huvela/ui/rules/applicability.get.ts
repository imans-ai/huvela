import { defineHuvelaRoute } from '../../../../kernel/http';
import { applicabilityOverview, rulesInputs } from '../../../../kernel/rules';

/** GET /api/huvela/ui/rules/applicability — applicability by Establishment, with the decisions waiting for a person. */
export default defineHuvelaRoute({
  permission: 'huvela.agreements.view',
  input: rulesInputs.applicabilityQuery,
  operation: applicabilityOverview,
});
