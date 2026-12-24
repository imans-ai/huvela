import { closingInputs, saveTimePeriodCalendar } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/worktime/calendars — a new version of a place's Time Period Calendar; opens the current period and its sheets. */
export default defineHuvelaRoute({
  permission: 'huvela.time.configure',
  input: closingInputs.calendarInput,
  operation: saveTimePeriodCalendar,
  status: 201,
});
