import { defineHuvelaRoute } from '../../../../../kernel/http';
import { getAgreement, rulesInputs } from '../../../../../kernel/rules';

/** GET /api/huvela/ui/rules/agreements/[id] — one agreement with its clauses, their versions, addenda and renewals. */
export default defineHuvelaRoute({
  permission: 'huvela.agreements.view',
  input: rulesInputs.agreementQuery,
  operation: getAgreement,
});
