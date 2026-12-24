import { saveAnnouncement, publicationsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/announcements — creates an announcement draft. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: publicationsInputs.createAnnouncementInput,
  operation: saveAnnouncement,
  status: 201,
});
