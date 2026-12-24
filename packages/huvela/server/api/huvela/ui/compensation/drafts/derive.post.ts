import { defineHuvelaRoute } from '../../../../../kernel/http';
import { deriveDraft, compensationStructuresInputs } from '../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/drafts/derive — a draft whose values are another structure × a factor. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.deriveInput,
  operation: deriveDraft,
  status: 201,
});
