import { announcementDraft, publicationsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/announcements/[id] — an announcement as its editor shows it. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: publicationsInputs.idInput,
  operation: announcementDraft,
});
