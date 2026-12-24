import { candidaciesInputs, holdCandidacy } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/candidacies/[id]/hold — puts a Candidacy on hold, with a reason and a review date. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.holdInput,
  operation: holdCandidacy,
});
