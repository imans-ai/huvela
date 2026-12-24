import { previewProgramming, programmingInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/me/preview — the checks of a proposal of yours, without saving it. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: programmingInputs.withLens(programmingInputs.previewShape, 'self'),
  operation: previewProgramming,
});
