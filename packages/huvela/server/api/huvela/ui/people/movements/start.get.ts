import { movementStart, movementsInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/movements/start — what the Movement form starts from: the groups a type may change and what each holds on the date. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.request',
  input: movementsInputs.startQuery,
  operation: movementStart,
});
