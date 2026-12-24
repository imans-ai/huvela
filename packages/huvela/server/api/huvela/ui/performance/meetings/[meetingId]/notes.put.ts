import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { meetingsInputs, saveSharedNotes } from '../../../../../../areas/performance';

/** PUT /api/huvela/ui/performance/meetings/[meetingId]/notes — writes the Shared Notes (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.notesInput,
  operation: saveSharedNotes,
});
