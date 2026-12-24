import { defineHuvelaRoute } from '../../../../kernel/http';
import { listJobFamilies, orgStructureInputs } from '../../../../areas/org';

/** GET /api/huvela/ui/org/job-families — the Job Families and family groups on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: orgStructureInputs.architectureQuery,
  operation: listJobFamilies,
});
