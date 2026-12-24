import { programmingDetail, programmingInputs } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/vacation/me/programmings/[id] — one programming of yours. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: programmingInputs.withLens(programmingInputs.detailShape, 'self'),
  operation: programmingDetail,
});
