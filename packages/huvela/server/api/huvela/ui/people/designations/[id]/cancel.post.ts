import { cancelDesignation, dependantsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/designations/[id]/cancel — cancels a Designation recorded by mistake, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: dependantsInputs.cancelDesignationInput,
  operation: cancelDesignation,
});
