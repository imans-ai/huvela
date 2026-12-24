import { movementsInputs, myMovementRequests } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/movements/mine — the Movements the viewer started ("My requests"). */
export default defineHuvelaRoute({
  permission: 'huvela.movements.request',
  input: movementsInputs.noInput,
  operation: myMovementRequests,
});
