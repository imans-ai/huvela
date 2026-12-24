import { evaluationInputs, scheduleInterview } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/interviews — schedules an Interview of a Candidacy. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: evaluationInputs.scheduleInput,
  operation: scheduleInterview,
});
