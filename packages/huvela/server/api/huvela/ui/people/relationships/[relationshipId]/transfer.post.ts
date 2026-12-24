import { chainsInputs, transferToEntity } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/[relationshipId]/transfer — transfers the person to another Legal Entity: the termination here and the hire there, one Approval Case (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: chainsInputs.transferInput,
  operation: transferToEntity,
  status: 201,
});
