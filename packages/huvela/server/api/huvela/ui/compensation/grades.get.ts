import { defineHuvelaRoute } from '../../../../kernel/http';
import { listGrades, compensationStructuresInputs } from '../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/grades — the Pay Grades on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.compensation.view',
  input: compensationStructuresInputs.listQuery,
  operation: listGrades,
});
