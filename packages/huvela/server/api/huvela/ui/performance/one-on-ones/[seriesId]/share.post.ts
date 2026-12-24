import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { meetingsInputs, shareHistory } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/one-on-ones/[seriesId]/share — the report shares an ended series with the new manager (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.shareInput,
  operation: shareHistory,
});
