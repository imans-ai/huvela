import { defineHuvelaRoute } from '../../../../../kernel/http';
import { programme, templatesInputs } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/programmes/[programmeId] — one Review Programme. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.programmeRef,
  operation: programme,
});
