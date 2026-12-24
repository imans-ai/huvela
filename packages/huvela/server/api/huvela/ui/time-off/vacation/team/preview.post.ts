import { previewProgramming, programmingInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/team/preview — the checks of a proposal for a report, without saving it. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: programmingInputs.withLens(programmingInputs.previewShape, 'team'),
  operation: previewProgramming,
});
