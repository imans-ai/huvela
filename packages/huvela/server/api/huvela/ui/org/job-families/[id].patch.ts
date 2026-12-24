import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveJobFamily, orgStructureInputs } from '../../../../../areas/org';

/** PATCH /api/huvela/ui/org/job-families/[id] — changes or retires a Job Family (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.jobFamilyChange,
  operation: saveJobFamily,
});
