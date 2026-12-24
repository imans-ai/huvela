import { defineHuvelaRoute } from '../../../../kernel/http';
import { calendarInputs, calendarYear } from '../../../../kernel/calendar';

/** GET /api/huvela/ui/calendar/year — an Establishment's or a Legal Entity's holidays in a year, with their sources and coverage. */
export default defineHuvelaRoute({
  permission: 'huvela.calendar.view',
  input: calendarInputs.yearQuery,
  operation: calendarYear,
});
