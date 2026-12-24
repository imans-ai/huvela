import { announcementsInputs, printableNotice } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/publications/[id]/notice — the printable notice of a common-area announcement; reading it is not an open. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: announcementsInputs.noticeQuery,
  operation: printableNotice,
});
