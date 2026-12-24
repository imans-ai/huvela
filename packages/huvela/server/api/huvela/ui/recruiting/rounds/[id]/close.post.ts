import { evaluationInputs, closeRound } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/rounds/[id]/close — the lead recruiter closes an evaluation round. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: evaluationInputs.closeRoundInput,
  operation: closeRound,
});
