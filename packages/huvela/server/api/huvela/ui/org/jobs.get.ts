import { defineHuvelaRoute } from '../../../../kernel/http';
import { listJobs, orgStructureInputs } from '../../../../areas/org';

/** GET /api/huvela/ui/org/jobs — the Job catalogue on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: orgStructureInputs.jobsQuery,
  operation: listJobs,
});
