import { evaluationInputs, saveScorecardDraft } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/scorecards/[id]/draft — saves the evaluator's unsent answers. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: evaluationInputs.draftInput,
  operation: saveScorecardDraft,
});
