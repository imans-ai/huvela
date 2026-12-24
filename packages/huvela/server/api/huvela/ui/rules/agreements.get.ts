import { defineHuvelaRoute } from '../../../../kernel/http';
import { listAgreements, rulesInputs } from '../../../../kernel/rules';

/** GET /api/huvela/ui/rules/agreements — the Collective Agreements with their term status and scope, and the choices a new one needs. */
export default defineHuvelaRoute({
  permission: 'huvela.agreements.view',
  input: rulesInputs.agreementsQuery,
  operation: listAgreements,
});
