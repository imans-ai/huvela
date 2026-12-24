import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveStructure, compensationStructuresInputs } from '../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/structures — creates a Pay Structure. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.structureInput,
  operation: saveStructure,
  status: 201,
});
