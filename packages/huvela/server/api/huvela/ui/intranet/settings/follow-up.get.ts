import { announcementsInputs, followUpSettings } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/settings/follow-up — "Show opened detail" for the Organization and each Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.configure',
  input: announcementsInputs.followUpSettingsQuery,
  operation: followUpSettings,
});
