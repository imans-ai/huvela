import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveStructure, compensationStructuresInputs } from '../../../../../areas/compensation';

/** PATCH /api/huvela/ui/compensation/structures/[id] — changes a structure (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.structureChange,
  operation: saveStructure,
});
