import { personGoals, planInputs } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/goals/people/[personId] — the goals of one Person's relationships the viewer sees (the Person Record tab). */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: planInputs.personGoalsQuery,
  operation: personGoals,
});
