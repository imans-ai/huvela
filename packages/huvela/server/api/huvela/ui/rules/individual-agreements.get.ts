import { defineHuvelaRoute } from '../../../../kernel/http';
import { listIndividualAgreements, rulesInputs } from '../../../../kernel/rules';

/** GET /api/huvela/ui/rules/individual-agreements — the individual agreements the viewer may read. */
export default defineHuvelaRoute({
  permission: 'huvela.agreements.view',
  input: rulesInputs.emptyQuery,
  operation: listIndividualAgreements,
});
