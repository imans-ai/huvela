import { payAuthorisationsInputs, recordAuthorisation } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/pay/authorisations — records the legal basis of a deduction. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAuthorisationsInputs.authorisationInput,
  operation: recordAuthorisation,
  status: 201,
});
