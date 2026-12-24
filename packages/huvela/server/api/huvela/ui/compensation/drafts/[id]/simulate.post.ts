import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { simulateDraft, compensationStructuresInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/drafts/[id]/simulate — the impact simulation on a date (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.simulateInput,
  operation: simulateDraft,
});
