import { endDesignation, dependantsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/designations/[id]/end — ends a Designation on a day (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: dependantsInputs.endDesignationInput,
  operation: endDesignation,
});
