import { payAuthorisationsInputs, revokeAuthorisation } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/authorisations/[authorisationId]/revoke — revokes an authorisation from a day (If-Match: its version). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payAuthorisationsInputs.revokeInput,
  operation: revokeAuthorisation,
});
