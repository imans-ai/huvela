import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveStructureDraft, compensationStructuresInputs } from '../../../../../areas/compensation';

/** PATCH /api/huvela/ui/compensation/drafts/[id] — saves a draft (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.draftChange,
  operation: saveStructureDraft,
});
