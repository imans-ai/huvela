import { defineHuvelaRoute } from '../../../../../kernel/http';
import { orgPositionInputs, savePosition } from '../../../../../areas/org';

/**
 * PATCH /api/huvela/ui/org/positions/[id] — saves a version of a Position, a Change or a Correction
 * (send `If-Match`). Changing the unit or Job of a filled Position also writes a Movement per holder.
 */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgPositionInputs.positionChange,
  operation: savePosition,
});
