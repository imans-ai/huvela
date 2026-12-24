import { evaluationInputs, interviewCalendarFile } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/interviews/[id]/calendar — the Interview's calendar file. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: evaluationInputs.byId,
  operation: interviewCalendarFile,
});
