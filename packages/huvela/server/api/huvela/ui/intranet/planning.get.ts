import { planning, publicationsInputs } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/intranet/planning — what the actor speaks for that is in review, scheduled, published or expiring in a window. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.announce',
  input: publicationsInputs.planningQuery,
  operation: planning,
});
