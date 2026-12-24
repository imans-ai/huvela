import { evaluationInputs, submitScorecard } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/scorecards/[id]/submit — submits a scorecard, or records a paper one on behalf. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: evaluationInputs.submitInput,
  operation: submitScorecard,
});
