import { evaluationInputs, rescheduleInterview } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/interviews/[id]/reschedule — moves an Interview to another time or place. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: evaluationInputs.rescheduleInput,
  operation: rescheduleInterview,
});
