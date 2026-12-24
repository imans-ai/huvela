import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { publishStructureVersion, compensationStructuresInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/drafts/[id]/publish — publishes the draft as a version (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.publish',
  input: compensationStructuresInputs.publishInput,
  operation: publishStructureVersion,
});
