import { defineHuvelaRoute } from '../../../../kernel/http';
import { listJobLevels, orgStructureInputs } from '../../../../areas/org';

/** GET /api/huvela/ui/org/job-levels — the Job Levels by Career Track on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: orgStructureInputs.architectureQuery,
  operation: listJobLevels,
});
