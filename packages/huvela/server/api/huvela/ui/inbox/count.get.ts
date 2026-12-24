import { defineHuvelaRoute } from '../../../../kernel/http';
import { inboxCount, inboxInputs } from '../../../../kernel/inbox';

/** GET /api/huvela/ui/inbox/count — how many items wait for the current person (the navigation badge). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: inboxInputs.empty,
  operation: inboxCount,
});
