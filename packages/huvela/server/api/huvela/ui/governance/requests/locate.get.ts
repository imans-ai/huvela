import { governanceInputs, locateSubject } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/requests/locate — what Huvela holds under an e-mail or a phone, for a request's intake. */
export default defineHuvelaRoute({
  permission: 'huvela.requests.manage',
  input: governanceInputs.locateInput,
  operation: locateSubject,
});
