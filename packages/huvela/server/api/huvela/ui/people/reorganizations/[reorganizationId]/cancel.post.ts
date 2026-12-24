import { cancelReorganization, reorganizationsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/reorganizations/[reorganizationId]/cancel — cancels an applied plan before its date (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: reorganizationsInputs.reasonInput,
  operation: cancelReorganization,
});
