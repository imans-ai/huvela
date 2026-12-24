import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { closeUnit, orgStructureInputs } from '../../../../../../areas/org';

/** POST /api/huvela/ui/org/units/[id]/close — closes a unit on a date (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.unitClose,
  operation: closeUnit,
});
