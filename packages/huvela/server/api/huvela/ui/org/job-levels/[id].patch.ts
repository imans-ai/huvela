import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveJobLevel, orgStructureInputs } from '../../../../../areas/org';

/** PATCH /api/huvela/ui/org/job-levels/[id] — changes or retires a Job Level (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.jobLevelChange,
  operation: saveJobLevel,
});
