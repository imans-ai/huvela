import { correctUpdate, updateInputs } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/goals/updates/[updateId]/correct — the author corrects their Goal Update, with a reason. */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: updateInputs.correctUpdateInput,
  operation: correctUpdate,
  status: 201,
});
