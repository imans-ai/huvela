import { chainsInputs, requestReinstatement } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/[relationshipId]/reinstatement — drafts the reinstatement of an ended relationship and submits it to its Approval Route (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: chainsInputs.reinstatementInput,
  operation: requestReinstatement,
  status: 201,
});
