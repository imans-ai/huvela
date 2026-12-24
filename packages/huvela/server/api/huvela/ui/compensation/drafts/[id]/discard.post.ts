import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { discardDraft, compensationStructuresInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/drafts/[id]/discard — closes a draft unpublished (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.discardInput,
  operation: discardDraft,
});
