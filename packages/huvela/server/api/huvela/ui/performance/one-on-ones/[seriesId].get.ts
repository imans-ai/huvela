import { defineHuvelaRoute } from '../../../../../kernel/http';
import { meetingsInputs, series } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/one-on-ones/[seriesId] — one series as the viewer's role sees it. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.seriesRef,
  operation: series,
});
