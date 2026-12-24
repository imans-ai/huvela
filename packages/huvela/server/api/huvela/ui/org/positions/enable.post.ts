import { defineHuvelaRoute } from '../../../../../kernel/http';
import { enablePositions, orgPositionInputs } from '../../../../../areas/org';

/**
 * POST /api/huvela/ui/org/positions/enable — switches position management on and backfills one
 * Position per current Assignment (idempotent). The switch lives in People settings.
 */
export default defineHuvelaRoute({
  permission: 'huvela.people.configure',
  input: orgPositionInputs.nothing,
  operation: enablePositions,
});
