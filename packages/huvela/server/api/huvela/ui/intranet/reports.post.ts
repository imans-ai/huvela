import { moderationInputs, report } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/intranet/reports — a Content Report on a Publication or comment the reader can see. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: moderationInputs.reportInput,
  operation: report,
});
