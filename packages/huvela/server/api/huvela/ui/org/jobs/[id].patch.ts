import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveJob, orgStructureInputs } from '../../../../../areas/org';

/** PATCH /api/huvela/ui/org/jobs/[id] — saves a version of a Job, a Change or a Correction (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.jobChange,
  operation: saveJob,
});
