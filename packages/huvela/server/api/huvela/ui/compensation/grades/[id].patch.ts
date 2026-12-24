import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveGrade, compensationStructuresInputs } from '../../../../../areas/compensation';

/** PATCH /api/huvela/ui/compensation/grades/[id] — changes or retires a Pay Grade (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.gradeChange,
  operation: saveGrade,
});
