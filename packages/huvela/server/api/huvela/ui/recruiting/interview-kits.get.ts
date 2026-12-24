import { evaluationInputs, interviewKits } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/interview-kits — the Interview Kits, for the settings and for asking for scorecards. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.view',
  input: evaluationInputs.kitsQuery,
  operation: interviewKits,
});
