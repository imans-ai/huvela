import { announcementsInputs, sendSafetyAlert } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/announcements/[id]/alert — the urgent safety alert of a published safety announcement, once, with its reason. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.alert',
  input: announcementsInputs.alertInput,
  operation: sendSafetyAlert,
});
