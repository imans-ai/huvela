import { evaluationInputs, cancelInterview } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/interviews/[id]/cancel — cancels an Interview with a reason. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: evaluationInputs.cancelInput,
  operation: cancelInterview,
});
