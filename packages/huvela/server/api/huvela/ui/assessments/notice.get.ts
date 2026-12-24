import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, notice } from '../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/notice — the notice of an instrument in a locale, with the hash to accept it by. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.noticeQuery,
  operation: notice,
});
