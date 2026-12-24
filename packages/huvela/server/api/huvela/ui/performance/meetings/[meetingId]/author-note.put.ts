import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { meetingsInputs, saveAuthorNote } from '../../../../../../areas/performance';

/** PUT /api/huvela/ui/performance/meetings/[meetingId]/author-note — writes the viewer's own Author Note (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.authorNoteInput,
  operation: saveAuthorNote,
});
