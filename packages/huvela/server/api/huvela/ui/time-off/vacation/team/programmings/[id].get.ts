import { programmingDetail, programmingInputs } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/vacation/team/programmings/[id] — one programming of a report. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: programmingInputs.withLens(programmingInputs.detailShape, 'team'),
  operation: programmingDetail,
});
