import { draftGoal, planInputs } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/goals/goals — drafts a goal in its owner's plan (send an Idempotency-Key). */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: planInputs.draftGoalInput,
  operation: draftGoal,
  status: 201,
});
