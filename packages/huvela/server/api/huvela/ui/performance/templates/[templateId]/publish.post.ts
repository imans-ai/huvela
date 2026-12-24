import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { templatesInputs, publishTemplate } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/templates/[templateId]/publish — publishes the draft as the next version (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.templateRef,
  operation: publishTemplate,
});
