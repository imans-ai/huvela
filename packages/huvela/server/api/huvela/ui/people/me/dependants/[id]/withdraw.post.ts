import { withdrawDependantProposal, dependantsInputs } from '../../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/people/me/dependants/[id]/withdraw — withdraws my waiting proposal (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: dependantsInputs.dependantRef,
  operation: withdrawDependantProposal,
});
