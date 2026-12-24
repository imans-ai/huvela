import { eventCalendarFile, eventsInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.intranet.view', input: eventsInputs.byId, operation: eventCalendarFile, noStore: true,
  responseHeaders: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'attachment; filename="event.ics"' },
});
