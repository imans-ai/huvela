import { defineHuvelaRoute } from '../../../../../kernel/http';
import { getJob, orgStructureInputs } from '../../../../../areas/org';

/** GET /api/huvela/ui/org/jobs/[id] — one Job on a date, with its history. */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: orgStructureInputs.recordQuery,
  operation: getJob,
});
