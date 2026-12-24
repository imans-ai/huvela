import { candidaciesInputs, candidacy } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/candidacies/[id] — the candidate record, in the viewer's role. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: candidaciesInputs.byId,
  operation: candidacy,
});
