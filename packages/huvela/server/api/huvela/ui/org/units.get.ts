import { defineHuvelaRoute } from '../../../../kernel/http';
import { unitTree, orgStructureInputs } from '../../../../areas/org';

/** GET /api/huvela/ui/org/units — the unit tree on a date (today by default), optionally for one Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: orgStructureInputs.unitTreeQuery,
  operation: unitTree,
});
