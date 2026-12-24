import { hiringInputs, cancelHiring } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/hiring/cancel — cancels a case and its relationship (If-Match: the case's version). */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.manage',
  input: hiringInputs.cancelInput,
  operation: cancelHiring,
});
