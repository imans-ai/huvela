import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { meetingsInputs, setMeetingState } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/meetings/[meetingId]/state — marks the Meeting held, skipped or cancelled (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.stateInput,
  operation: setMeetingState,
});
