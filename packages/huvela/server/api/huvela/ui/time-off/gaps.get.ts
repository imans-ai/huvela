import { gapWorklist, handoffsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/gaps — attendance gaps from time tracking waiting for a classification. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: handoffsInputs.gapsQuery,
  operation: gapWorklist,
});
