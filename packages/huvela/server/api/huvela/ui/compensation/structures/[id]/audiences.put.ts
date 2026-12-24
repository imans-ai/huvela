import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { setRangeAudiences, compensationStructuresInputs } from '../../../../../../areas/compensation';

/** PUT /api/huvela/ui/compensation/structures/[id]/audiences — who may see the ranges (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.audiencesInput,
  operation: setRangeAudiences,
});
