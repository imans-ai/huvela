import { hiringInputs, hiringCase } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/journeys/hiring/[caseId] — one Hiring Case for HR. */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.view',
  input: hiringInputs.byCase,
  operation: hiringCase,
});
