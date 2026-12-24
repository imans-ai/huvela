import { defineHuvelaRoute } from '../../../../kernel/http';
import { mapJobToGrade, compensationStructuresInputs } from '../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/grade-mappings — maps a Job to a grade from a date, with evidence (send `If-Match` once the mapping exists). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.mappingInput,
  operation: mapJobToGrade,
  status: 201,
});
