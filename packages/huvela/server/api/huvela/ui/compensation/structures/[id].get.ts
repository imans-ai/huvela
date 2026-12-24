import { defineHuvelaRoute } from '../../../../../kernel/http';
import { getStructure, compensationStructuresInputs } from '../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/structures/[id] — one structure with every version. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.recordQuery,
  operation: getStructure,
});
