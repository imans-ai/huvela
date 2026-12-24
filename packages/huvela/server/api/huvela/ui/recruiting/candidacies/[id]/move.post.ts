import { candidaciesInputs, moveCandidacy } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/candidacies/[id]/move — moves a Candidacy to a stage. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.moveInput,
  operation: moveCandidacy,
});
