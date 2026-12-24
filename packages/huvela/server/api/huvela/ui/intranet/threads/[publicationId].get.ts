import { interactionsInputs, thread } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/threads/[publicationId] — the comments of a Publication as the reader sees them, with reaction counts and the reader's own. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: interactionsInputs.threadQuery,
  operation: thread,
});
