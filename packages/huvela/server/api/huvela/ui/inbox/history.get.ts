import { defineHuvelaRoute } from '../../../../kernel/http';
import { inboxHistory, inboxInputs } from '../../../../kernel/inbox';

/** GET /api/huvela/ui/inbox/history — one page of what the current person already decided, completed, accepted or saw, newest first. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: inboxInputs.historyQuery,
  operation: inboxHistory,
});
