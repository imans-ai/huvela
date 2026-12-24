import { appointHead, managementInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/people/appointments/head — appoints the head of a unit from a date; returns the access diff applied. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: managementInputs.appointHeadInput,
  operation: appointHead,
});
