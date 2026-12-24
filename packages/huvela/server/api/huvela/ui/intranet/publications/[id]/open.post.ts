import { announcementsInputs, openAnnouncement } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/publications/[id]/open — the full view of an announcement, after the notice; the only thing that counts as opening it. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: announcementsInputs.openInput,
  operation: openAnnouncement,
});
