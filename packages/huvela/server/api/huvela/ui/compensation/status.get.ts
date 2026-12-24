import { defineHuvelaRoute } from '../../../../kernel/http';
import { architectureStatus, compensationStructuresInputs } from '../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/status — what job architecture and pay guidance is set up. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.onQuery,
  operation: architectureStatus,
});
