import { announcementsInputs, setFollowUpDetail } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/settings/follow-up — turns "Show opened detail" on or off for the Organization or one Legal Entity (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.configure',
  input: announcementsInputs.setFollowUpDetailInput,
  operation: setFollowUpDetail,
});
