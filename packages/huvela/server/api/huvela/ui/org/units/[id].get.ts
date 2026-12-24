import { defineHuvelaRoute } from '../../../../../kernel/http';
import { getUnit, orgStructureInputs } from '../../../../../areas/org';

/** GET /api/huvela/ui/org/units/[id] — one unit on a date, with its path, children and history. */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: orgStructureInputs.recordQuery,
  operation: getUnit,
});
