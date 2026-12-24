import { evaluationInputs, requestScorecards } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/scorecards — asks evaluators for scorecards on a Candidacy. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: evaluationInputs.requestInput,
  operation: requestScorecards,
});
