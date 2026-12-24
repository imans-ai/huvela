import { withdrawMovement, movementsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/movements/[movementId]/withdraw — withdraws a Movement that is not applied (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.movements.request',
  input: movementsInputs.withdrawInput,
  operation: withdrawMovement,
});
