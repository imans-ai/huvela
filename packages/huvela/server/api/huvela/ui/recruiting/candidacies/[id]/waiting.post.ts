import { candidaciesInputs, setWaitingForCandidate } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/candidacies/[id]/waiting — marks a Candidacy as waiting for the candidate, or no longer. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.waitingInput,
  operation: setWaitingForCandidate,
});
