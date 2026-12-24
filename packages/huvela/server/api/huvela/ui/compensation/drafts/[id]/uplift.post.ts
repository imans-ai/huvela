import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { upliftDraft, compensationStructuresInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/drafts/[id]/uplift — raises every range by a percentage (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.upliftInput,
  operation: upliftDraft,
});
