import { defineHuvelaRoute } from '../../../../../kernel/http';
import { belowMinimum, compensationStructuresInputs } from '../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/worklists/below-minimum — people below their range minimum on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.onQuery,
  operation: belowMinimum,
});
