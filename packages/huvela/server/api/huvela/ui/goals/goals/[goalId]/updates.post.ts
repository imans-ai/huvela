import { postUpdate, updateInputs } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/goals/goals/[goalId]/updates — posts a Goal Update (send an Idempotency-Key). */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: updateInputs.postUpdateInput,
  operation: postUpdate,
  status: 201,
});
