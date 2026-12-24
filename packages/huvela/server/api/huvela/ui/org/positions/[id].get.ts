import { defineHuvelaRoute } from '../../../../../kernel/http';
import { getPosition, orgPositionInputs } from '../../../../../areas/org';

/** GET /api/huvela/ui/org/positions/[id] — one Position on a date, with its history and holdings. */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: orgPositionInputs.positionQuery,
  operation: getPosition,
});
