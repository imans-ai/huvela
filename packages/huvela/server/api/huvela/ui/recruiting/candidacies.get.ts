import { candidaciesInputs, candidacyList } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/candidacies?openingId= — the Candidacies of an Opening, the board's list twin. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: candidaciesInputs.listQuery,
  operation: candidacyList,
});
