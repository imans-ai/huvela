import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveJobFamily, orgStructureInputs } from '../../../../areas/org';

/** POST /api/huvela/ui/org/job-families — creates a Job Family or a family group. */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.jobFamilyInput,
  operation: saveJobFamily,
  status: 201,
});
