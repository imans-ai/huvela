import { defineHuvelaRoute } from '../../../../kernel/http';
import { previewRange, compensationStructuresInputs } from '../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/range-preview — the range a proposed hire would get. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.proposedHireQuery,
  operation: previewRange,
});
