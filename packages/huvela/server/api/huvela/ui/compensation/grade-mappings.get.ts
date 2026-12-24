import { defineHuvelaRoute } from '../../../../kernel/http';
import { gradeMappings, compensationStructuresInputs } from '../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/grade-mappings — every Job with its grade mappings on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.onQuery,
  operation: gradeMappings,
});
