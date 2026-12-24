import { defineHuvelaRoute } from '../../../../kernel/http';
import { inbox, inboxInputs } from '../../../../kernel/inbox';

/** GET /api/huvela/ui/inbox — one page of what waits for the current person, with the counts by kind. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: inboxInputs.pageQuery,
  operation: inbox,
});
