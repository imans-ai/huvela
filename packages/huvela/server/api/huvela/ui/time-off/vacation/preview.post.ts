import { previewProgramming, programmingInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/preview — the checks of a placement, without saving it. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: programmingInputs.withLens(programmingInputs.previewShape, 'hr'),
  operation: previewProgramming,
});
