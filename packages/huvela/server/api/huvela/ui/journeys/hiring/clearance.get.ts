import { hiringInputs, clearance } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/journeys/hiring/clearance?relationshipId=&date= — whether a relationship is Cleared to Start. */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.view',
  input: hiringInputs.clearanceQuery,
  operation: clearance,
});
