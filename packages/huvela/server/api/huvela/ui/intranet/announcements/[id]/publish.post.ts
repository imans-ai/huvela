import { publish, publicationsInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/announcements/[id]/publish — publishes now or at a time, with the warnings acknowledged (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: publicationsInputs.publishInput,
  operation: publish,
});
