import { manageAudience, planInputs } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** PUT /api/huvela/ui/goals/goals/[goalId]/audience — visibility, Contributors and Reporters (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: planInputs.manageAudienceInput,
  operation: manageAudience,
});
