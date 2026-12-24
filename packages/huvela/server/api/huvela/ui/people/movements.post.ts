import { movementsInputs, proposeMovement } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/people/movements — proposes a Movement: creates or revises a draft (send `If-Match` when revising) and returns its validation and review. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.request',
  input: movementsInputs.proposeInput,
  operation: proposeMovement,
});
