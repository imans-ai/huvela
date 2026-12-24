import { evaluationInputs, evaluationOf } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/candidacies/[id]/evaluation — the interviews, scorecards and Decisions of a Candidacy, in the viewer's role. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: evaluationInputs.evaluationQuery,
  operation: evaluationOf,
});
