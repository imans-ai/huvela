import { defineHuvelaRoute } from '../../../../kernel/http';
import { resolveForJob, competenciesInputs } from '../../../../areas/competencies';

/** GET /api/huvela/ui/competencies/job-profile — the profile a Job expects on a date, with the source of each level. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: competenciesInputs.jobProfileQuery,
  operation: resolveForJob,
});
