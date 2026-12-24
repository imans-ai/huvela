import { managerCandidates, placementInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/relationships/managers — relationships that may be named as a manager on a date, matching the typed words, inside the viewer's population. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: placementInputs.managerCandidatesQuery,
  operation: managerCandidates,
});
