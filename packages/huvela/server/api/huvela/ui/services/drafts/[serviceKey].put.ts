import { requestsInputs, saveDraft } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/services/drafts/[serviceKey] — keeps the viewer's unsent form on the server for seven days. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.draftInput,
  operation: saveDraft,
});
