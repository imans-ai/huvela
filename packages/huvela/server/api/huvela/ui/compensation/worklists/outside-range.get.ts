import { defineHuvelaRoute } from '../../../../../kernel/http';
import { outsideRange, compensationStructuresInputs } from '../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/worklists/outside-range — people below their range minimum or above its maximum on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.onQuery,
  operation: outsideRange,
});
