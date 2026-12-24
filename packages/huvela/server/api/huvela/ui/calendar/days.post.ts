import { defineHuvelaRoute } from '../../../../kernel/http';
import { addCalendarDay, calendarInputs } from '../../../../kernel/calendar';

/** POST /api/huvela/ui/calendar/days — adds an Organization day to a Legal Entity's or an Establishment's calendar. */
export default defineHuvelaRoute({
  permission: 'huvela.calendar.manage',
  input: calendarInputs.dayInput,
  operation: addCalendarDay,
  status: 201,
});
