import { defineHuvelaRoute } from '../../../../kernel/http';
import { templatesInputs, templates } from '../../../../areas/performance';

/** GET /api/huvela/ui/performance/templates — every Review Template with its version in force. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.nothing,
  operation: templates,
});
