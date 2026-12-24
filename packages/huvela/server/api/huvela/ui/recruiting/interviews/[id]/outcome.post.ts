import { evaluationInputs, recordInterviewOutcome } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/interviews/[id]/outcome — records that an Interview was held or a no-show. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: evaluationInputs.outcomeInput,
  operation: recordInterviewOutcome,
});
