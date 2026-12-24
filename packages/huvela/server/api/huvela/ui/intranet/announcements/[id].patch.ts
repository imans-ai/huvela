import { saveAnnouncement, publicationsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PATCH /api/huvela/ui/intranet/announcements/[id] — edits an announcement (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: publicationsInputs.updateAnnouncementInput,
  operation: saveAnnouncement,
});
