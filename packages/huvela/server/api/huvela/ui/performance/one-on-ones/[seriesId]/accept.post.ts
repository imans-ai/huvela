import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { meetingsInputs, acceptSeries } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/one-on-ones/[seriesId]/accept — the other person accepts a proposed series (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.seriesRef,
  operation: acceptSeries,
});
