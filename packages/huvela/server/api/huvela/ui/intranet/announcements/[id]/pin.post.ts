import { pin, publicationsInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/announcements/[id]/pin — pins an important announcement until a time, or unpins it (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: publicationsInputs.pinInput,
  operation: pin,
});
