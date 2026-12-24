import { defineHuvelaRoute } from '../../../../kernel/http';
import { inboxInputs, markSeen } from '../../../../kernel/inbox';

/** POST /api/huvela/ui/inbox/seen — the current person saw one of their Inbox Acknowledgements; it leaves their Inbox. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: inboxInputs.seen,
  operation: markSeen,
});
