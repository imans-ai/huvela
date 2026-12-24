import { defineHuvelaRoute } from '../../../../kernel/http';
import { listStructures, compensationStructuresInputs } from '../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/structures — the Pay Structures with the version in force on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.structuresQuery,
  operation: listStructures,
});
