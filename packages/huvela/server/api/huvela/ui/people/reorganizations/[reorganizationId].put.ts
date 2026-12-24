import { changeReorganization, reorganizationsInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/people/reorganizations/[reorganizationId] — changes a draft plan (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: reorganizationsInputs.changeInput,
  operation: changeReorganization,
});
