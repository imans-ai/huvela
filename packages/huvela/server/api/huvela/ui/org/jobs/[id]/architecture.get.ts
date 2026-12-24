import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { jobArchitecture, orgStructureInputs } from '../../../../../../areas/org';

/** GET /api/huvela/ui/org/jobs/[id]/architecture — family, level and the typical next Jobs on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: orgStructureInputs.recordQuery,
  operation: jobArchitecture,
});
