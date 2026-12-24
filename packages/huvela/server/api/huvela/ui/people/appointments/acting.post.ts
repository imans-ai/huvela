import { appointActing, managementInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/people/appointments/acting — appoints an Acting Manager over a headship or a named manager for a period. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: managementInputs.appointActingInput,
  operation: appointActing,
});
