import { programmingDetail, programmingInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/vacation/programmings/[id] — one programming. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: programmingInputs.withLens(programmingInputs.detailShape, 'hr'),
  operation: programmingDetail,
});
