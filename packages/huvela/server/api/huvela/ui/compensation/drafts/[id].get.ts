import { defineHuvelaRoute } from '../../../../../kernel/http';
import { getDraft, compensationStructuresInputs } from '../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/drafts/[id] — one draft with its comparison and simulation. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.idOnly,
  operation: getDraft,
});
