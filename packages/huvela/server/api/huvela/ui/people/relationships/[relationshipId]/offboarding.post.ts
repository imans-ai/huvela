import { chainsInputs, handOverTermination } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/[relationshipId]/offboarding — hands the termination step (the last day worked, a reason) over to an Offboarding Case in `journeys` (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: chainsInputs.terminationInput,
  operation: handOverTermination,
  status: 201,
});
