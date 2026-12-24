import { appointmentCalendarFile, appointmentInputs } from '../../../../../../areas/services';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: ANY_SESSION, input: appointmentInputs.byId, operation: appointmentCalendarFile, noStore: true,
  responseHeaders: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'attachment; filename="appointment.ics"' },
});
