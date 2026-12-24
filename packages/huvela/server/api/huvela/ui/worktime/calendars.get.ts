import { closingInputs, timePeriodCalendars } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/worktime/calendars — the Time Period Calendars. */
export default defineHuvelaRoute({
  permission: 'huvela.time.view',
  input: closingInputs.entityFilter,
  operation: timePeriodCalendars,
});
