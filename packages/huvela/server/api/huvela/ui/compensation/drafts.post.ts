import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveStructureDraft, compensationStructuresInputs } from '../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/drafts — starts a draft from the version in force on its date. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.draftInput,
  operation: saveStructureDraft,
  status: 201,
});
