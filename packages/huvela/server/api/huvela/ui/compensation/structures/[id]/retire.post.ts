import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { retireStructure, compensationStructuresInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/structures/[id]/retire — retires a structure from a date (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.retireInput,
  operation: retireStructure,
});
