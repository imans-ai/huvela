import { defineHuvelaRoute } from '../../../../../kernel/http';
import { meetingsInputs, meeting } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/meetings/[meetingId] — one Meeting as the viewer's role sees it. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.meetingRef,
  operation: meeting,
});
