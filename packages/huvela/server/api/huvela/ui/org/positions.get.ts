import { defineHuvelaRoute } from '../../../../kernel/http';
import { listPositions, orgPositionInputs } from '../../../../areas/org';

/** GET /api/huvela/ui/org/positions — the Positions on a date with their derived occupancy (empty while position management is off). */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: orgPositionInputs.positionsQuery,
  operation: listPositions,
});
