import { defineHuvelaRoute } from '../../../../../kernel/http';
import { compareVersions, compensationStructuresInputs } from '../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/structures/compare — a structure on two dates, grade by grade. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.compareQuery,
  operation: compareVersions,
});
