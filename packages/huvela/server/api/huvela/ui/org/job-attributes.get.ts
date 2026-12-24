import { defineHuvelaRoute } from '../../../../kernel/http';
import { jobAttributeSchemas, orgStructureInputs } from '../../../../areas/org';

/** GET /api/huvela/ui/org/job-attributes — the Job attribute schema of every Country Pack in use, for the Job form. */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: orgStructureInputs.onQuery,
  operation: jobAttributeSchemas,
});
