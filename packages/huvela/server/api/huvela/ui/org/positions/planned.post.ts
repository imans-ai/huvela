import { defineHuvelaRoute } from '../../../../../kernel/http';
import { createPlannedPositions, orgPositionInputs } from '../../../../../areas/org';

/**
 * POST /api/huvela/ui/org/positions/planned — creates one planned Position per People Budget line,
 * idempotent per line (refused while position management is off).
 */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgPositionInputs.plannedPositionsInput,
  operation: createPlannedPositions,
});
