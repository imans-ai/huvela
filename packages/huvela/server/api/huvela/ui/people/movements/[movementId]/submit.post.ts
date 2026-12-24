import { submitMovement, movementsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/movements/[movementId]/submit — submits the draft to its Approval Route (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.movements.request',
  input: movementsInputs.movementRef,
  operation: submitMovement,
});
