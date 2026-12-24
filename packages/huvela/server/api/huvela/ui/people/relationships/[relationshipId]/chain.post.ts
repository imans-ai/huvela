import { chainsInputs, correctChain } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/[relationshipId]/chain — corrects the predecessor, the succession kind or the recognised service, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: chainsInputs.correctChainInput,
  operation: correctChain,
});
