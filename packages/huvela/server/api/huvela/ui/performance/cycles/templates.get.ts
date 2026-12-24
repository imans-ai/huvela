import { defineHuvelaRoute } from '../../../../../kernel/http';
import { templatesInputs, templates } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/cycles/templates — the templates a cycle may be launched from. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.manage',
  input: templatesInputs.nothing,
  operation: templates,
});
