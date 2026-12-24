import { endAppointment, managementInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/appointments/[appointmentId]/end — ends an appointment on a last day, or cancels it before its first (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: managementInputs.endAppointmentInput,
  operation: endAppointment,
});
