import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { deactivateJob, orgStructureInputs } from '../../../../../../areas/org';

/** POST /api/huvela/ui/org/jobs/[id]/deactivate — stops offering a Job from a date (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.jobDeactivation,
  operation: deactivateJob,
});
