import { movementDetail, movementsInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/movements/[movementId] — one Movement: before and after, review, Documents, Acceptances, Corrections and actions. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.request',
  input: movementsInputs.movementRef,
  operation: movementDetail,
});
