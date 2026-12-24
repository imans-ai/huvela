import { checkPublication, publicationsInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/announcements/[id]/check — whom the current version addresses and its warnings. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.post',
  input: publicationsInputs.checkQuery,
  operation: checkPublication,
});
