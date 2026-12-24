import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { meetingsInputs, icsFor } from '../../../../../../areas/performance';

/** GET /api/huvela/ui/performance/meetings/[meetingId]/ics — the Meeting as an .ics file: the date and a link. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.meetingRef,
  operation: icsFor,
});
