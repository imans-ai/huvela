import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { meetingsInputs, endSeries } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/one-on-ones/[seriesId]/end — a participant ends or declines the series (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.seriesRef,
  operation: endSeries,
});
