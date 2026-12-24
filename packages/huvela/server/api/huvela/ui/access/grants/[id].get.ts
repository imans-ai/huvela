import { defineHuvelaRoute } from '../../../../../kernel/http';
import { accessInputs, getGrant } from '../../../../../kernel/access';

/** GET /api/huvela/ui/access/grants/[id] — one Grant, read-only: population, period, reason, who gave it and when. */
export default defineHuvelaRoute({
  permission: 'huvela.access.view',
  input: accessInputs.byId,
  operation: getGrant,
});
