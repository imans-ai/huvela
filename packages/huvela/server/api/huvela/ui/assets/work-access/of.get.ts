import { workAccessOf, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/assets/work-access/of — the Work Access of one relationship. */
export default defineHuvelaRoute({
  permission: 'huvela.work_access.view',
  input: workAccessInputs.ofRelationshipQuery,
  operation: workAccessOf,
});
