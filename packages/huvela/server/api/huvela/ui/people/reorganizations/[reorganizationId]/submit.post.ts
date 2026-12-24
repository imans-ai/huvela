import { submitReorganization, reorganizationsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/reorganizations/[reorganizationId]/submit — submits a draft plan to its approver (send `If-Match`); refused while it has issues or shares a unit with another submitted plan. */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: reorganizationsInputs.planRef,
  operation: submitReorganization,
});
