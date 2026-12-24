import { announcementsInputs, confirmations } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/**
 * GET /api/huvela/ui/intranet/confirmations/[publicationId] — the publishing team's Follow-up List of
 * one announcement, within the Grant population. The operation checks
 * `huvela.intranet.readership_view`, or `huvela.intranet.announce` for the author's own. States only:
 * there is no export, print or other format of this list.
 */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: announcementsInputs.publicationListQuery,
  operation: confirmations,
});
