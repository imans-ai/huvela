import { managementInputs, previewAppointment } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/people/appointments/preview — the access diff (and the pack's review) of an appointment, or of ending one, without recording it. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: managementInputs.previewInput,
  operation: previewAppointment,
});
