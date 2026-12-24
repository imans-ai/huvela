import { candidaciesInputs, closeCandidacy } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/candidacies/[id]/close — closes a Candidacy with a reason. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.closeInput,
  operation: closeCandidacy,
});
