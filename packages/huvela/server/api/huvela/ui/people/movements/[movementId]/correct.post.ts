import { correctMovement, movementsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/movements/[movementId]/correct — drafts a Correction Movement of an applied past Movement. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: movementsInputs.correctInput,
  operation: correctMovement,
});
