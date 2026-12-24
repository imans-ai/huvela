import { defineHuvelaRoute } from '../../../../kernel/http';
import { orgPositionInputs, savePosition } from '../../../../areas/org';

/** POST /api/huvela/ui/org/positions — creates a Position from `validFrom` (refused while position management is off). */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgPositionInputs.positionInput,
  operation: savePosition,
  status: 201,
});
