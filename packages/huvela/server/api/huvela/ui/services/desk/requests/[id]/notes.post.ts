import { addNote, requestsInputs } from '../../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/services/desk/requests/[id]/notes — an Internal Note (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: requestsInputs.noteInput,
  operation: addNote,
});
