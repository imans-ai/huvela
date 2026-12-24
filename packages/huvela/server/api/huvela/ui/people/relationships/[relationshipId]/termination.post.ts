import { chainsInputs, requestTermination } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/[relationshipId]/termination — drafts the termination (the last day worked, a reason) and submits it to its Approval Route (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: chainsInputs.terminationInput,
  operation: requestTermination,
  status: 201,
});
