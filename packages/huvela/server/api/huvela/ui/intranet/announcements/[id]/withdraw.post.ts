import { withdraw, publicationsInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/announcements/[id]/withdraw — withdraws an announcement with a reason (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: publicationsInputs.withdrawInput,
  operation: withdraw,
});
