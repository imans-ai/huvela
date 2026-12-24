import { cancelMovement, movementsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/movements/[movementId]/cancel — cancels an applied Movement whose effective date is ahead (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: movementsInputs.cancelInput,
  operation: cancelMovement,
});
