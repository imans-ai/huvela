import { candidaciesInputs, reopenCandidacy } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/candidacies/[id]/reopen — reopens a closed Candidacy with a reason. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.reopenInput,
  operation: reopenCandidacy,
});
