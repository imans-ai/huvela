import { listMovements, movementsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/movements — the Movements the viewer may see, newest effective date first. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: movementsInputs.listQuery,
  operation: listMovements,
});
