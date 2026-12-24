import { designate, dependantsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/people/designations — designates a Dependant for a purpose as HR, or changes a Designation with `id` (send `If-Match`); may return the exclusive-purpose warning. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: dependantsInputs.designateInput,
  operation: designate,
});
