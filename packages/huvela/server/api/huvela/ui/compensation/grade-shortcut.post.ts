import { defineHuvelaRoute } from '../../../../kernel/http';
import { applyGradeShortcut, compensationStructuresInputs } from '../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/grade-shortcut — one grade per level or per Job, for a first run. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_structures.manage',
  input: compensationStructuresInputs.shortcutInput,
  operation: applyGradeShortcut,
  status: 201,
});
