import { evaluationInputs, myInterviews } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/interviews/mine — the viewer's Interviews as an interviewer. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: evaluationInputs.nothing,
  operation: myInterviews,
});
