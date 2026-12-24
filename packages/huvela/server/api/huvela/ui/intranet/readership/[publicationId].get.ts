import { announcementsInputs, readership } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/readership/[publicationId] — live totals and the frozen, suppressed breakdowns of one announcement. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.readership_view',
  input: announcementsInputs.publicationListQuery,
  operation: readership,
});
