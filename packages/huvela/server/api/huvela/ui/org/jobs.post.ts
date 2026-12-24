import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveJob, orgStructureInputs } from '../../../../areas/org';

/** POST /api/huvela/ui/org/jobs — creates a Job, offered from `validFrom`. */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.jobInput,
  operation: saveJob,
  status: 201,
});
