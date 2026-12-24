import { hiringInputs, generateKit } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/hiring/kit — generates the Hiring Document Kit's missing documents. */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.manage',
  input: hiringInputs.byCase,
  operation: generateKit,
});
