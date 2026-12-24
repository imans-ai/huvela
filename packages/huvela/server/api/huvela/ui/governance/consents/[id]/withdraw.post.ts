import { governanceInputs, withdrawConsent } from '../../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/governance/consents/[id]/withdraw — withdraws a consent (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.requests.manage',
  input: governanceInputs.withdrawInput,
  operation: withdrawConsent,
});
