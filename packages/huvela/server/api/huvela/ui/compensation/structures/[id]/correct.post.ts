import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { correctStructureVersion, compensationStructuresInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/structures/[id]/correct — corrects a published version, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.publish',
  input: compensationStructuresInputs.correctionInput,
  operation: correctStructureVersion,
});
