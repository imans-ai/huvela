import { payAuthorisationsInputs, savePayee } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/authorisations/[authorisationId]/payee — keeps the Payee of an authorisation (If-Match: the authorisation's version). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAuthorisationsInputs.payeeInput,
  operation: savePayee,
});
