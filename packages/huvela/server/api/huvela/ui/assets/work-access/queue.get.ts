import { accessQueue, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/assets/work-access/queue — the access Custodian queue. */
export default defineHuvelaRoute({
  permission: 'huvela.work_access.view',
  input: workAccessInputs.accessQueueQuery,
  operation: accessQueue,
});
