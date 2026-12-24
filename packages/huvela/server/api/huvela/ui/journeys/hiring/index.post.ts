import { hiringInputs, openHiringCase } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/hiring — opens (or finds) the Hiring Case of a Person's draft relationship. */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.manage',
  input: hiringInputs.openInput,
  operation: openHiringCase,
  status: 201,
});
