import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { meetingsInputs, planMeeting } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/one-on-ones/[seriesId]/meetings — plans a Meeting. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.planInput,
  operation: planMeeting,
});
