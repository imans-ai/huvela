import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveJobLevel, orgStructureInputs } from '../../../../areas/org';

/** POST /api/huvela/ui/org/job-levels — creates a Job Level on a Career Track. */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.jobLevelInput,
  operation: saveJobLevel,
  status: 201,
});
