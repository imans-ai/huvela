import { candidaciesInputs, releaseHold } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/candidacies/[id]/release — releases the hold of a Candidacy. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.byId,
  operation: releaseHold,
});
