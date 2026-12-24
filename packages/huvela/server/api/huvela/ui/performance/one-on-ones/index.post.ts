import { defineHuvelaRoute } from '../../../../../kernel/http';
import { meetingsInputs, startSeries } from '../../../../../areas/performance';

/** POST /api/huvela/ui/performance/one-on-ones — starts a 1:1 Series with another person. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.startInput,
  operation: startSeries,
});
