import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveGrade, compensationStructuresInputs } from '../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/grades — creates a Pay Grade. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.gradeInput,
  operation: saveGrade,
  status: 201,
});
