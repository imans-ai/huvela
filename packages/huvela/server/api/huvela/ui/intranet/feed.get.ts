import { feed, feedInputs } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/intranet/feed — the reader's feed: a tab, a Space or kind filter and a cursor. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: feedInputs.feedQuery,
  operation: feed,
});
