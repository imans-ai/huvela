import { defineHuvelaRoute } from '../../../../../kernel/http';
import { calendarInputs, removeCalendarDay } from '../../../../../kernel/calendar';

/** DELETE /api/huvela/ui/calendar/days/[id] — removes an Organization day (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.calendar.manage',
  input: calendarInputs.dayRemoval,
  operation: removeCalendarDay,
});
